package store

import (
	"context"
	"testing"
	"time"

	"codex-window-refresh/internal/core"
	"codex-window-refresh/internal/v2/events"
	"codex-window-refresh/internal/v2/policy"
	"codex-window-refresh/internal/v2/quota"
)

func TestStandbyQueryDemandAndBackoff(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	at := time.Now().UTC()
	a := schedulingFixture(t, s, at)
	b := queryTestAccount("b")
	if err := s.SyncInventory(ctx, []Account{a, b}); err != nil {
		t.Fatal(err)
	}
	c := policy.DefaultScheduling()
	c.Enabled = true
	if _, err := s.SaveScheduling(ctx, 0, c); err != nil {
		t.Fatal(err)
	}
	var seq uint64
	demand := func(binding string) {
		t.Helper()
		e := events.Event{Kind: "standby_query", Sequence: seq + 1, At: time.Now().UTC(), RequestID: a.ID, SourceBinding: a.Binding, AccountID: b.ID, Binding: binding}
		if _, err := s.ApplyEvents(ctx, batch(seq, e)); err != nil {
			t.Fatal(err)
		}
		seq++
	}
	demand("obsolete")
	queryTestNoClaim(t, s, at.Add(time.Second))
	q := policy.DefaultQuery()
	q.ExcludedHours = []string{"00:00-24:00"}
	saveQueryTestSettings(t, s, q)
	demand(b.Binding)
	queryTestNoClaim(t, s, at.Add(time.Second))
	q.ExcludedHours = nil
	saveQueryTestSettings(t, s, q)
	demand(b.Binding)
	demand(b.Binding)
	if count := queryTestCount(t, s, "SELECT count(*) FROM query_plans WHERE trigger='standby_query'"); count != 1 {
		t.Fatal(count)
	}
	snap, err := s.RoutingSnapshot(ctx, at.Add(time.Second))
	if err != nil || !snap.Identities[1].StandbyPending {
		t.Fatal(snap, err)
	}
	run, err := s.ClaimAt(ctx, at.Add(time.Second))
	if err != nil || run.Account.Binding != b.Binding {
		t.Fatal(run, err)
	}
	if err = s.Finish(ctx, run, nil, "quota_rate_limited"); err != nil {
		t.Fatal(err)
	}
	demand(b.Binding)
	queryTestNoClaim(t, s, at.Add(time.Second))
	snap, err = s.RoutingSnapshot(ctx, at.Add(time.Second))
	if err != nil || snap.Identities[1].StandbyPending || snap.Identities[1].StandbyRetryAt < at.Add(29*time.Second).Unix() {
		t.Fatal(snap, err)
	}
	// Once backoff has elapsed the same credential may be probed again.
	if _, err = s.db.Exec("UPDATE query_timers SET updated_at=?", queryStamp(at.Add(-time.Minute))); err != nil {
		t.Fatal(err)
	}
	demand(b.Binding)
	c.EarlySwitchPercent = 0
	if _, err = s.SaveScheduling(ctx, 1, c); err != nil {
		t.Fatal(err)
	}
	demand(b.Binding)
	queryTestNoClaim(t, s, at.Add(time.Second))
	if count := queryTestCount(t, s, "SELECT count(*) FROM job_items WHERE phase='cancelled'"); count != 1 {
		t.Fatal(count)
	}
}

func TestRoutingFiveHourWatermarkAndReset(t *testing.T) {
	at := time.Now().UTC()
	w := &core.WindowEvidence{State: core.WindowActive, ResetAt: at.Add(time.Minute), Remaining: &core.QuotaAmount{Value: 5.1, Unit: "percent"}}
	q := quota.Snapshot{FiveHour: w, ObservedAt: at}
	remaining, until := routingFiveHour(q, 300, at)
	if remaining == nil || *remaining != 5.1 || until != w.ResetAt.Unix() {
		t.Fatal(remaining, until)
	}
	if value, _ := routingFiveHour(q, 300, w.ResetAt); value != nil {
		t.Fatal("expired window", *value)
	}
	q.Fields = map[string]quota.Stamp{"five_hour": {ObservedAt: at.Add(-6 * time.Minute)}}
	if value, _ := routingFiveHour(q, 300, at); value != nil {
		t.Fatal("stale field refreshed by another window", *value)
	}
	q.Fields = nil
	w.State = core.WindowUnknown
	w.Remaining.Value = 100
	if value, _ := routingFiveHour(q, 300, at); value == nil || *value != 100 {
		t.Fatal("new unused account missing balance")
	}
}

func TestStandbySharesManualQueryAndLeavesItRunnableWhenDisabled(t *testing.T) {
	ctx := context.Background()
	s := openTest(t)
	a := schedulingFixture(t, s, time.Now().UTC())
	b := queryTestAccount("b")
	if err := s.SyncInventory(ctx, []Account{a, b}); err != nil {
		t.Fatal(err)
	}
	config := policy.DefaultScheduling()
	config.Enabled = true
	if _, err := s.SaveScheduling(ctx, 0, config); err != nil {
		t.Fatal(err)
	}
	manual := createQueryTestJob(t, s, "manual-b", b.ID)
	if err := s.Expand(ctx, manual, []Account{b}); err != nil {
		t.Fatal(err)
	}
	demand := events.Event{Kind: "standby_query", Sequence: 1, At: time.Now().UTC(), RequestID: a.ID, SourceBinding: a.Binding, AccountID: b.ID, Binding: b.Binding}
	if _, err := s.ApplyEvents(ctx, batch(0, demand)); err != nil {
		t.Fatal(err)
	}
	var job string
	if err := s.db.QueryRow("SELECT job_id FROM query_timers WHERE kind='standby_query'").Scan(&job); err != nil || job != manual.ID {
		t.Fatal(job, err)
	}
	config.Enabled = false
	if _, err := s.SaveScheduling(ctx, 1, config); err != nil {
		t.Fatal(err)
	}
	run, err := s.ClaimAt(ctx, time.Now().UTC())
	if err != nil || run.Account.ID != b.ID {
		t.Fatal(run, err)
	}
}

func TestFiveHourThresholdRanges(t *testing.T) {
	for _, fields := range []struct {
		query, change int
		valid         bool
	}{
		{10, 5, true}, {5, 5, true}, {100, 100, true}, {0, 0, true}, {10, 0, true}, {5, 6, false}, {-1, 0, false}, {10, -1, false}, {101, 5, false},
	} {
		c := policy.DefaultScheduling()
		c.StandbyQueryPercent, c.EarlySwitchPercent = policy.ThresholdPercent(fields.query), policy.ThresholdPercent(fields.change)
		if (c.Validate() == nil) != fields.valid {
			t.Fatalf("query %d, switch %d: got %v", fields.query, fields.change, c.Validate())
		}
	}
}
