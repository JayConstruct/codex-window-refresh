package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"sort"
	"time"

	"codex-window-refresh/internal/core"
	"codex-window-refresh/internal/v2/quota"
)

const DashboardQuotaMaxAge = 5 * time.Minute
const DashboardRecentLimit = 20

type DashboardTasks struct {
	Active   int `json:"active"`
	Querying int `json:"querying"`
}

type JobCounts struct {
	Completed int `json:"completed"`
	Failed    int `json:"failed"`
	Total     int `json:"total"`
	Waiting   int `json:"waiting"`
	Querying  int `json:"querying"`
}

type JobSummary struct {
	JobCounts
	ID          string `json:"id"`
	Target      string `json:"target"`
	Phase       string `json:"phase"`
	CreatedAt   string `json:"created_at"`
	UpdatedAt   string `json:"updated_at"`
	ErrorCode   string `json:"error_code,omitempty"`
	Trigger     string `json:"trigger"`
	ScheduledAt string `json:"scheduled_at,omitempty"`
	HoldReason  string `json:"hold_reason,omitempty"`
}

type JobSummaryPage struct {
	Revision uint64       `json:"view_revision"`
	Jobs     []JobSummary `json:"jobs"`
}

type DashboardEvent struct {
	ID        string `json:"id"`
	Kind      string `json:"kind"`
	At        string `json:"at,omitempty"`
	Phase     string `json:"phase"`
	JobID     string `json:"job_id,omitempty"`
	AccountID string `json:"account_id,omitempty"`
	Detail    string `json:"detail"`
	Code      string `json:"code"`
	Severity  string `json:"severity"`
}

type Dashboard struct {
	Revision         uint64 `json:"view_revision"`
	AccountsRevision uint64 `json:"accounts_revision"`
	dashboardAccountCounts
	Errors       int              `json:"errors"`
	Tasks        DashboardTasks   `json:"tasks"`
	RecentJobs   []JobSummary     `json:"recent_jobs"`
	ActiveJobs   []JobSummary     `json:"active_jobs"`
	RecentEvents []DashboardEvent `json:"recent_events"`
}

type dashboardAccountCounts struct {
	Total             int `json:"total"`
	Available         int `json:"available"`
	Normal            int `json:"normal"`
	QuotaExhausted    int `json:"quota_exhausted"`
	QuotaRestricted   int `json:"quota_restricted"`
	Disabled          int `json:"disabled"`
	Unavailable       int `json:"unavailable"`
	Capacity          int `json:"capacity"`
	QuotaAvailable    int `json:"quota_available"`
	Enabled           int `json:"enabled"`
	UnknownEnabled    int `json:"unknown_enabled"`
	FiveHourExhausted int `json:"five_hour_exhausted"`
	WeeklyExhausted   int `json:"weekly_exhausted"`
	UnknownQuota      int `json:"unknown_quota"`
}

func quotaFieldObservedAt(snapshot quota.Snapshot, field string) time.Time {
	if stamp, exists := snapshot.Fields[field]; exists {
		return stamp.ObservedAt
	}
	return snapshot.ObservedAt
}

func freshQuotaField(snapshot quota.Snapshot, field string, at time.Time) bool {
	observed := quotaFieldObservedAt(snapshot, field)
	return !observed.IsZero() && !observed.After(at) && at.Sub(observed) <= DashboardQuotaMaxAge
}

func decodeQuotaSnapshot(raw []byte) *quota.Snapshot {
	var snapshot quota.Snapshot
	if json.Unmarshal(raw, &snapshot) != nil {
		return nil
	}
	return &snapshot
}

func quotaState(raw []byte, at time.Time) (bool, bool) {
	return snapshotState(decodeQuotaSnapshot(raw), at)
}

// Weekly-only Pro balances can be displayed but cannot prove an active five-hour cycle.
func balanceFields(snapshot *quota.Snapshot) []string {
	if snapshot == nil || snapshot.Permission == nil || snapshot.Weekly == nil {
		return nil
	}
	if snapshot.FiveHour == nil {
		if snapshot.PlanType != "pro" {
			return nil
		}
		return []string{"permission", "weekly"}
	}
	return []string{"permission", "five_hour", "weekly"}
}

func snapshotState(snapshot *quota.Snapshot, at time.Time) (bool, bool) {
	fields := balanceFields(snapshot)
	if fields == nil {
		return false, false
	}
	for _, field := range fields {
		if !freshQuotaField(*snapshot, field, at) {
			return false, false
		}
	}
	if *snapshot.Permission != core.PermissionAllowed && *snapshot.Permission != core.PermissionBlocked {
		return false, false
	}
	for _, window := range []*core.WindowEvidence{snapshot.FiveHour, snapshot.Weekly} {
		if window == nil {
			continue
		}
		switch window.State {
		case core.WindowActive, core.WindowInactive, core.WindowExpired:
		default:
			return false, false
		}
		if window.Remaining == nil || math.IsNaN(window.Remaining.Value) || math.IsInf(window.Remaining.Value, 0) || window.Remaining.Value < 0 {
			return false, false
		}
		if window.State == core.WindowActive && (window.ResetAt.IsZero() || !at.Before(window.ResetAt)) {
			return false, false
		}
	}
	capacity := snapshot.FiveHour != nil && *snapshot.Permission == core.PermissionAllowed && snapshot.FiveHour.State == core.WindowActive && snapshot.FiveHour.Remaining.Value > 0 && snapshot.Weekly.State != core.WindowExpired && snapshot.Weekly.Remaining.Value > 0
	return true, capacity
}

// Display availability uses the last reported balance until its reset boundary.
// Active-window capacity above remains fresh evidence for automatic preparation.
func snapshotAvailable(snapshot *quota.Snapshot, at time.Time) bool {
	fields := balanceFields(snapshot)
	if fields == nil || *snapshot.Permission != core.PermissionAllowed {
		return false
	}
	for _, field := range fields {
		observed := quotaFieldObservedAt(*snapshot, field)
		if observed.IsZero() || observed.After(at) {
			return false
		}
	}
	for _, window := range []*core.WindowEvidence{snapshot.FiveHour, snapshot.Weekly} {
		if window == nil {
			continue
		}
		if window.State != core.WindowActive && window.State != core.WindowInactive && window.State != core.WindowUnknown {
			return false
		}
		if window.Remaining == nil || math.IsNaN(window.Remaining.Value) || math.IsInf(window.Remaining.Value, 0) || window.Remaining.Value <= 0 || window.Remaining.Unit == "percent" && window.Remaining.Value > 100 {
			return false
		}
		if !window.ResetAt.IsZero() && !at.Before(window.ResetAt) || window.State == core.WindowActive && window.ResetAt.IsZero() {
			return false
		}
	}
	return true
}

func recentJobs(ctx context.Context, tx *sql.Tx, limit int) ([]JobSummary, error) {
	return jobSummaries(ctx, tx, limit, false)
}

func dashboardErrorCode(code string) string {
	switch code {
	case "", "quota_query_timeout", "query_interrupted", "bridge_unavailable", "bridge_busy", "bridge_instance_changed", "bridge_transport_failed", "bridge_protocol_incompatible", "bridge_response_invalid", "host_callback_failed", "inventory_too_large", "account_identity_ambiguous", "account_identity_unavailable", "account_binding_changed", "account_not_found", "quota_credential_missing", "quota_proxy_invalid", "quota_transport_failed", "quota_authentication_failed", "quota_upstream_forbidden", "quota_upstream_rate_limited", "quota_upstream_http_failed", "quota_body_failed", "quota_response_too_large", "quota_response_unrecognized", "quota_clock_changed", "quota_query_failed", "queue_full", "storage_unavailable":
		return code
	}
	return "quota_query_failed"
}

func jobSummaries(ctx context.Context, tx *sql.Tx, limit int, active bool, ids ...string) ([]JobSummary, error) {
	if limit < 1 || limit > 100 {
		return nil, errors.New("invalid_limit")
	}
	order := "ORDER BY j.updated_at DESC,j.id DESC"
	args := []any{}
	if len(ids) > 0 {
		raw, err := json.Marshal(ids)
		if err != nil {
			return nil, err
		}
		order = "WHERE j.id IN (SELECT value FROM json_each(?)) " + order
		args = append(args, string(raw))
	}
	args = append(args, limit)
	if active {
		order = "WHERE j.phase IN ('queued','running','blocked') ORDER BY j.created_at,j.id"
	}
	settings, err := readQuerySettings(ctx, tx)
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, `SELECT j.id,j.target,j.phase,j.created_at,j.updated_at,
 (SELECT count(*) FROM job_items i WHERE i.job_id=j.id AND i.phase='completed'),
 (SELECT count(*) FROM job_items i WHERE i.job_id=j.id AND i.phase='failed'),
 (SELECT count(*) FROM job_items i WHERE i.job_id=j.id),
 COALESCE(NULLIF(j.error_code,''),(SELECT i.error_code FROM job_items i WHERE i.job_id=j.id AND i.phase='failed' ORDER BY i.account_id LIMIT 1),''),
 COALESCE(p.trigger,CASE WHEN j.target='' THEN 'manual_batch' ELSE 'manual_single' END),
 COALESCE((SELECT min(q.scheduled_at) FROM query_schedule q JOIN job_items i ON i.job_id=q.job_id AND i.account_id=q.account_id WHERE i.job_id=j.id AND i.phase='queued'),''),
 (SELECT count(*) FROM job_items i WHERE i.job_id=j.id AND i.phase='queued'),
 (SELECT count(*) FROM job_items i WHERE i.job_id=j.id AND i.phase='running'),COALESCE(p.automatic,0)
 FROM jobs j LEFT JOIN query_plans p ON p.job_id=j.id `+order+` LIMIT ?`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	jobs := []JobSummary{}
	for rows.Next() {
		var job JobSummary
		var automatic bool
		if err = rows.Scan(&job.ID, &job.Target, &job.Phase, &job.CreatedAt, &job.UpdatedAt, &job.Completed, &job.Failed, &job.Total, &job.ErrorCode, &job.Trigger, &job.ScheduledAt, &job.Waiting, &job.Querying, &automatic); err != nil {
			return nil, err
		}
		job.ErrorCode = dashboardErrorCode(job.ErrorCode)
		if automatic && job.Waiting > 0 && job.Querying == 0 && !settings.Config.Allowed(time.Now()) {
			job.HoldReason = "excluded_hours"
		}
		jobs = append(jobs, job)
	}
	return jobs, rows.Err()
}

func (s *Store) RecentJobs(ctx context.Context, limit int) ([]JobSummary, error) {
	page, err := s.RecentJobsPage(ctx, limit)
	return page.Jobs, err
}

func (s *Store) RecentJobsPage(ctx context.Context, limit int, ids ...string) (JobSummaryPage, error) {
	page := JobSummaryPage{Jobs: []JobSummary{}}
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return page, err
	}
	defer tx.Rollback()
	if err = tx.QueryRowContext(ctx, "SELECT revision FROM view_state WHERE singleton=1").Scan(&page.Revision); err != nil {
		return page, err
	}
	page.Jobs, err = jobSummaries(ctx, tx, limit, false, ids...)
	if err != nil {
		return page, err
	}
	return page, tx.Commit()
}

func (s *Store) Dashboard(ctx context.Context) (Dashboard, error) {
	view, err := s.Overview(ctx)
	return view.Dashboard, err
}

type cachedDashboardAccounts struct {
	revision    uint64
	from, until time.Time
	counts      dashboardAccountCounts
}

func nextQuotaTransition(snapshot *quota.Snapshot, at, until time.Time) time.Time {
	consider := func(t time.Time) {
		if t.After(at) && (until.IsZero() || t.Before(until)) {
			until = t
		}
	}
	for _, field := range []string{"permission", "five_hour", "weekly"} {
		observed := quotaFieldObservedAt(*snapshot, field)
		consider(observed)
		consider(observed.Add(DashboardQuotaMaxAge + time.Nanosecond))
	}
	for _, w := range []*core.WindowEvidence{snapshot.FiveHour, snapshot.Weekly} {
		if w != nil {
			consider(w.ResetAt)
		}
	}
	return until
}

func (s *Store) dashboardAccountTotals(ctx context.Context, tx *sql.Tx, revision uint64, at time.Time) (dashboardAccountCounts, error) {
	if cached := s.dashboardAccounts.Load(); cached != nil && cached.revision == revision && !at.Before(cached.from) && (cached.until.IsZero() || at.Before(cached.until)) {
		return cached.counts, nil
	}
	rows, err := tx.QueryContext(ctx, "SELECT status,"+accountDisplayStatusSQL+",COALESCE(quota,'') FROM accounts WHERE status!='removed'")
	if err != nil {
		return dashboardAccountCounts{}, err
	}
	defer rows.Close()
	var dashboard dashboardAccountCounts
	var until time.Time
	for rows.Next() {
		var status, display, raw string
		if err = rows.Scan(&status, &display, &raw); err != nil {
			return dashboardAccountCounts{}, err
		}
		dashboard.Total++
		switch display {
		case "available":
			dashboard.Normal++
		case "quota_exhausted":
			dashboard.QuotaExhausted++
		case "quota_restricted":
			dashboard.QuotaRestricted++
		}
		switch status {
		case "available":
			dashboard.Available++
		case "disabled":
			dashboard.Disabled++
		default:
			dashboard.Unavailable++
		}
		snapshot := decodeQuotaSnapshot([]byte(raw))
		if snapshot != nil {
			until = nextQuotaTransition(snapshot, at, until)
		}
		known, capacity := snapshotState(snapshot, at)
		available := status == "available" && snapshotAvailable(snapshot, at)
		if available {
			dashboard.QuotaAvailable++
		}
		if status != "disabled" {
			dashboard.Enabled++
			if display != "quota_exhausted" && display != "quota_restricted" && (!known || status != "available") {
				dashboard.UnknownEnabled++
			}
		}
		if display == "quota_exhausted" && snapshot != nil {
			if snapshot.Weekly != nil && snapshot.Weekly.Remaining != nil && snapshot.Weekly.Remaining.Value == 0 {
				dashboard.WeeklyExhausted++
			} else {
				dashboard.FiveHourExhausted++
			}
		}

		if !known {
			dashboard.UnknownQuota++
		}
		if status == "available" && capacity {
			dashboard.Capacity++
		}
	}
	if err = rows.Err(); err != nil {
		return dashboardAccountCounts{}, err
	}
	rows.Close()
	s.dashboardAccounts.Store(&cachedDashboardAccounts{revision: revision, from: at, until: until, counts: dashboard})
	return dashboard, nil
}

func (s *Store) readDashboard(ctx context.Context, tx *sql.Tx, revision, accountsRevision uint64, inventory InventoryStatus) (Dashboard, error) {
	dashboard := Dashboard{Revision: revision, AccountsRevision: accountsRevision, RecentJobs: []JobSummary{}, ActiveJobs: []JobSummary{}, RecentEvents: []DashboardEvent{}}
	counts, err := s.dashboardAccountTotals(ctx, tx, accountsRevision, time.Now().UTC())
	if err != nil {
		return dashboard, err
	}
	dashboard.dashboardAccountCounts = counts
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM jobs WHERE phase IN ('queued','running','blocked')").Scan(&dashboard.Tasks.Active); err != nil {
		return dashboard, err
	}
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM query_runs WHERE phase='running'").Scan(&dashboard.Tasks.Querying); err != nil {
		return dashboard, err
	}
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM jobs WHERE phase IN ('failed','blocked')").Scan(&dashboard.Errors); err != nil {
		return dashboard, err
	}
	var wakeErrors int
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM wake_jobs WHERE phase IN ('failed','unknown')").Scan(&wakeErrors); err != nil {
		return dashboard, err
	}
	dashboard.Errors += wakeErrors
	dashboard.Errors += dashboard.Unavailable
	dashboard.RecentJobs, err = recentJobs(ctx, tx, DashboardRecentLimit)
	if err != nil {
		return dashboard, err
	}
	dashboard.ActiveJobs, err = jobSummaries(ctx, tx, DashboardRecentLimit, true)
	if err != nil {
		return dashboard, err
	}
	for _, job := range dashboard.RecentJobs {
		severity, code := "info", "quota_query_"+job.Phase
		detail := "额度查询状态更新"
		switch job.Phase {
		case "queued":
			detail = "额度查询等待执行"
		case "running":
			detail = "额度查询执行中"
		case "completed":
			detail = "额度查询已完成"
		case "failed":
			detail = "额度查询失败"
		case "blocked":
			detail = "额度查询等待 CPA 连接"
		}
		if job.Phase == "failed" || job.Phase == "blocked" {
			severity = "error"
		}
		dashboard.RecentEvents = append(dashboard.RecentEvents, DashboardEvent{ID: "job:" + job.ID, Kind: "quota_query", At: job.UpdatedAt, Phase: job.Phase, JobID: job.ID, AccountID: job.Target, Detail: detail, Code: code, Severity: severity})
	}
	wakeRows, err := tx.QueryContext(ctx, "SELECT id,account_id,phase,updated_at FROM wake_jobs ORDER BY updated_at DESC,id DESC LIMIT ?", DashboardRecentLimit)
	if err != nil {
		return dashboard, err
	}
	for wakeRows.Next() {
		var id, accountID, phase, updated string
		if err = wakeRows.Scan(&id, &accountID, &phase, &updated); err != nil {
			wakeRows.Close()
			return dashboard, err
		}
		severity, detail := "info", "模型唤醒任务状态更新"
		if phase == "unknown" {
			severity, detail = "error", "模型唤醒结果未知，禁止自动重发"
		} else if phase == "failed" {
			severity, detail = "error", "模型唤醒失败"
		} else if phase == "verifying" {
			detail = "模型已返回，等待窗口证据核实"
		} else if phase == "completed" {
			detail = "模型唤醒已核实活动窗口"
		} else if phase == "skipped" {
			detail = "模型唤醒已跳过，无需重复唤醒"
		}
		dashboard.RecentEvents = append(dashboard.RecentEvents, DashboardEvent{ID: "wake:" + id, Kind: "model_wake", At: updated, Phase: phase, JobID: id, AccountID: accountID, Detail: detail, Code: "model_wake_" + phase, Severity: severity})
	}
	err = wakeRows.Err()
	wakeRows.Close()
	if err != nil {
		return dashboard, err
	}
	if inventory.Status == "ready" && inventory.LastSuccessAt != "" {
		dashboard.RecentEvents = append(dashboard.RecentEvents, DashboardEvent{ID: "inventory", Kind: "inventory", At: inventory.LastSuccessAt, Phase: "ready", Detail: "CPA 账号清单已同步", Code: "inventory_synced", Severity: "info"})
	} else if inventory.Status == "unavailable" {
		dashboard.Errors++
		dashboard.RecentEvents = append(dashboard.RecentEvents, DashboardEvent{ID: "inventory", Kind: "inventory", Phase: "unavailable", Detail: "CPA 账号清单同步失败", Code: "inventory_sync_failed", Severity: "error"})
	}
	sort.SliceStable(dashboard.RecentEvents, func(first, second int) bool {
		if dashboard.RecentEvents[first].At == "" || dashboard.RecentEvents[second].At == "" {
			return dashboard.RecentEvents[first].At == "" && dashboard.RecentEvents[second].At != ""
		}
		return dashboard.RecentEvents[first].At > dashboard.RecentEvents[second].At
	})
	if len(dashboard.RecentEvents) > DashboardRecentLimit {
		dashboard.RecentEvents = dashboard.RecentEvents[:DashboardRecentLimit]
	}
	return dashboard, nil
}
