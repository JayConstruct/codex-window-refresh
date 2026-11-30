package store

import (
	"context"
	"database/sql"
	"sort"
)

// The trafficReader semaphore serializes access. Keep one selection per store,
// independent of the requested page. No request or response bodies are cached.
type cachedTrafficList struct {
	filter   TrafficFilter
	revision uint64
	summary  TrafficSummary
	facets   TrafficFacets
	limited  bool
	ids      []string // Free-text matches, including reasons from earlier attempts.
}

type trafficListMetadata struct {
	summary                   TrafficSummary
	projects                  map[string]string
	callers, models, accounts map[string]bool
}

func (m *trafficListMetadata) dimensions(project, name, caller, model string) {
	if m.projects == nil {
		m.projects = map[string]string{}
		m.callers = map[string]bool{}
		m.models = map[string]bool{}
		m.accounts = map[string]bool{}
	}
	if project != "" {
		m.projects[project] = name
	}
	if caller != "" {
		m.callers[caller] = true
	}
	if model != "" {
		m.models[model] = true
	}
}

func (m *trafficListMetadata) add(r TrafficRecord) {
	m.dimensions(r.Project, r.ProjectName, r.Caller, r.Model)
	m.summary.Requests++
	m.summary.Attempts += r.AttemptCount
	if r.Recovered {
		m.summary.Recovered++
	}
	if r.Status == "unknown" {
		m.summary.Unknown++
	}
	for _, a := range r.Attempts {
		if a.Executed {
			m.accounts[a.AccountID] = true
		}
	}
}

func (m *trafficListMetadata) finish(p *TrafficPage) {
	p.Summary = m.summary
	p.Total = m.summary.Requests
	for project, name := range m.projects {
		p.Facets.Projects = append(p.Facets.Projects, TrafficFacetProject{ID: project, Name: name})
	}
	sort.Slice(p.Facets.Projects, func(i, j int) bool { return p.Facets.Projects[i].ID < p.Facets.Projects[j].ID })
	sorted := func(values map[string]bool) []string {
		result := make([]string, 0, len(values))
		for v := range values {
			result = append(result, v)
		}
		sort.Strings(result)
		return result
	}
	p.Facets.Callers = sorted(m.callers)
	p.Facets.Models = sorted(m.models)
	p.Facets.Accounts = sorted(m.accounts)
	boundTrafficPage(p)
}

func trafficPageRange(p *TrafficPage) (int, int) {
	p.Page = min(p.Page, max(1, (p.Total+p.Limit-1)/p.Limit))
	start := (p.Page - 1) * p.Limit
	return start, min(start+p.Limit, p.Total)
}

// Only these four fixed column names are supplied by the callers below.
func finalTrafficDimension(field string) string {
	value := "json_extract(a.data,'$." + field + "')"
	return "COALESCE((SELECT " + value + " FROM traffic_attempts a WHERE a.request_id=r.id AND " + value + "!='' ORDER BY a.created_at DESC,a.id DESC LIMIT 1),r." + field + ")"
}

func trafficListScope(f TrafficFilter) (string, []any) {
	where := "(" + userTrafficEvidenceSQL + ")"
	var args []any
	if f.From != "" {
		where += " AND r.created_at>=?"
		args = append(args, f.From)
	}
	if f.To != "" {
		where += " AND r.created_at<?"
		args = append(args, f.To)
	}
	for _, dim := range []struct{ field, value string }{{"project", f.Project}, {"model", f.Model}, {"caller", f.Caller}, {"session", f.Session}} {
		if dim.value != "" && (dim.value != "all" || dim.field == "session") {
			where += " AND " + finalTrafficDimension(dim.field) + "=?"
			args = append(args, dim.value)
		}
	}
	if f.Account != "" && f.Account != "all" {
		// A running selection is visible immediately. For completed requests
		// a lifecycle account needs execution evidence, as in readUserTraffic.
		where += ` AND (EXISTS(SELECT 1 FROM traffic_attempts a WHERE a.request_id=r.id AND a.executed=1 AND a.account_id=?)
 OR (r.account_id=? AND (r.status='running' OR (r.status='completed' AND EXISTS(SELECT 1 FROM traffic_attempts a WHERE a.request_id=r.id AND a.executed=1)))))`
		args = append(args, f.Account, f.Account)
	}
	const rejected = "EXISTS(SELECT 1 FROM traffic_attempts a WHERE a.request_id=r.id AND a.executed=0 AND a.status='not_sent')"
	switch f.Status {
	case "", "all":
	case "failed":
		where += " AND r.status='failed' AND NOT " + rejected
	case "not_sent":
		where += " AND (r.status='not_sent' OR (r.status='failed' AND " + rejected + "))"
	default:
		where += " AND r.status=?"
		args = append(args, f.Status)
	}
	return where, args
}

func (s *Store) userTrafficList(ctx context.Context, tx *sql.Tx, f TrafficFilter, p *TrafficPage) error {
	var revision uint64
	if err := tx.QueryRowContext(ctx, "SELECT revision FROM traffic_list_state WHERE singleton=1").Scan(&revision); err != nil {
		return err
	}
	key := f
	key.Page, key.Limit = 0, 0
	where, args := trafficListScope(f)
	cached := s.trafficListCache
	if cached == nil || cached.revision != revision || cached.filter != key {
		var m trafficListMetadata
		var ids []string
		if f.Search == "" {
			if err := m.readTotals(ctx, tx, where, args); err != nil {
				return err
			}
		} else {
			// Free text can match a project name or a previous attempt's reason.
			var err error
			ids, err = m.filteredIDs(ctx, tx, f, where, args)
			if err != nil {
				return err
			}
		}
		m.finish(p)
		cached = &cachedTrafficList{key, revision, p.Summary, p.Facets, p.FacetsLimited, ids}
		s.trafficListCache = cached
	}
	p.Summary, p.Total, p.Facets, p.FacetsLimited = cached.summary, cached.summary.Requests, cached.facets, cached.limited
	start, end := trafficPageRange(p)
	var ids []string
	if cached.ids != nil {
		ids = cached.ids[start:end]
	} else {
		ids = []string{}
		rows, err := tx.QueryContext(ctx, "SELECT r.id FROM traffic_requests r WHERE "+where+" ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?", append(args, p.Limit, start)...)
		if err != nil {
			return err
		}
		for rows.Next() {
			var id string
			if err = rows.Scan(&id); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, id)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
	}
	records, err := readUserTraffic(ctx, tx, "", ids)
	if err != nil {
		return err
	}
	for i := range records {
		records[i].Attempts = nil
	}
	p.Records = records
	return nil
}

func (m *trafficListMetadata) filteredIDs(ctx context.Context, tx *sql.Tx, f TrafficFilter, where string, args []any) ([]string, error) {
	// Stream one chronological request and its ordered attempts at a time.
	// The detail reader shares selection/recovery rules, but search needs no
	// token counts, evidence payloads, response details or attempt timing.
	query := `SELECT r.id,r.request_id,r.project,COALESCE(p.name,''),r.caller,r.session,r.model,r.account_id,r.status,r.created_at,
 COALESCE(json_extract(r.data,'$.selection_id'),''),COALESCE(json_extract(r.data,'$.reason'),''),
 a.id,COALESCE(a.selection_id,''),COALESCE(a.account_id,''),COALESCE(a.status,''),COALESCE(a.reason,''),COALESCE(a.executed,0),
 COALESCE(json_extract(a.data,'$.project'),''),COALESCE(ap.name,''),COALESCE(json_extract(a.data,'$.caller'),''),
 COALESCE(json_extract(a.data,'$.session'),''),COALESCE(json_extract(a.data,'$.model'),'')
 FROM traffic_requests r LEFT JOIN traffic_attempts a ON a.request_id=r.id
 LEFT JOIN routing_projects p ON p.project=r.project
 LEFT JOIN routing_projects ap ON ap.project=json_extract(a.data,'$.project')
 WHERE ` + where + ` ORDER BY r.created_at DESC,r.id DESC,a.created_at,a.id`
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	matching := []string{}
	var current TrafficRecord
	var selection trafficSelection
	flush := func() {
		if current.ID == "" {
			return
		}
		selection.finish(&current)
		if trafficMatches(current, f) {
			matching = append(matching, current.ID)
			m.add(current)
		}
	}
	var r TrafficRecord
	var attempt TrafficAttempt
	var attemptID sql.NullString
	var projectName string
	for rows.Next() {
		if err := rows.Scan(&r.ID, &r.RequestID, &r.Project, &r.ProjectName, &r.Caller, &r.Session, &r.Model, &r.AccountID, &r.Status, &r.CreatedAt, &r.SelectionID, &r.Reason,
			&attemptID, &attempt.SelectionID, &attempt.AccountID, &attempt.Status, &attempt.Reason, &attempt.Executed, &attempt.Project, &projectName, &attempt.Caller, &attempt.Session, &attempt.Model); err != nil {
			return nil, err
		}
		if current.ID != r.ID {
			flush()
			attempts := current.Attempts[:0]
			current = r
			current.Attempts = attempts
			selection = selectedTrafficAccount(r)
		}
		if attemptID.Valid {
			selection.add(&current, attempt)
			if attempt.Project != "" {
				current.ProjectName = projectName
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	flush()
	return matching, nil
}

// For a chronological page the summary needs counts and final dimensions,
// not decoded request bodies, token details, per-session matrices or evidence.
// The final dimension is the latest nonempty value in attempt order.
func (m *trafficListMetadata) readTotals(ctx context.Context, tx *sql.Tx, where string, args []any) error {
	query := `WITH selected AS MATERIALIZED (
 SELECT r.id,r.status,` + finalTrafficDimension("project") + ` AS project,` + finalTrafficDimension("model") + ` AS model,` + finalTrafficDimension("caller") + ` AS caller,
 CASE WHEN r.status='completed' AND r.account_id='' THEN COALESCE((SELECT a.account_id FROM traffic_attempts a WHERE a.request_id=r.id AND a.executed=1 AND a.account_id!='' ORDER BY a.created_at,a.id LIMIT 1),'') ELSE r.account_id END AS account_id
 FROM traffic_requests r WHERE ` + where + `),
 grouped AS (
 SELECT r.project,r.model,r.caller,count(*) AS requests,sum(r.status='unknown') AS unknown,
 sum((SELECT count(*) FROM traffic_attempts a WHERE a.request_id=r.id AND a.executed=1)) AS attempts,
 sum(r.status='completed' AND EXISTS(SELECT 1 FROM traffic_attempts a WHERE a.request_id=r.id AND a.executed=1 AND a.status='completed' AND a.account_id=r.account_id)
 AND EXISTS(SELECT 1 FROM traffic_attempts a WHERE a.request_id=r.id AND a.executed=1 AND a.status='failed' AND a.account_id!=r.account_id)) AS recovered
 FROM selected r GROUP BY r.project,r.model,r.caller)
 SELECT g.project,COALESCE(p.name,''),g.caller,g.model,g.requests,g.unknown,g.attempts,g.recovered FROM grouped g LEFT JOIN routing_projects p ON p.project=g.project`
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	for rows.Next() {
		var project, name, caller, model string
		var counts TrafficSummary
		if err = rows.Scan(&project, &name, &caller, &model, &counts.Requests, &counts.Unknown, &counts.Attempts, &counts.Recovered); err != nil {
			rows.Close()
			return err
		}
		m.dimensions(project, name, caller, model)
		m.summary.Requests += counts.Requests
		m.summary.Unknown += counts.Unknown
		m.summary.Attempts += counts.Attempts
		m.summary.Recovered += counts.Recovered
	}
	err = rows.Err()
	rows.Close()
	if err != nil || m.summary.Attempts == 0 {
		return err
	}
	rows, err = tx.QueryContext(ctx, "SELECT DISTINCT a.account_id FROM traffic_requests r JOIN traffic_attempts a ON a.request_id=r.id AND a.executed=1 WHERE "+where, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var account string
		if err = rows.Scan(&account); err != nil {
			return err
		}
		m.accounts[account] = true
	}
	return rows.Err()
}
