package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"codex-window-refresh/internal/v2/events"
	"codex-window-refresh/internal/v2/quota"
)

func standbyReset(q quota.Snapshot, binding string) time.Time {
	if q.Binding == binding && q.FiveHour == nil && q.PlanType == "pro" && q.Weekly != nil {
		return q.Weekly.ResetAt
	}
	if q.Binding == binding && q.FiveHour != nil {
		return q.FiveHour.ResetAt
	}
	return time.Time{}
}

// The bridge supplies only the chosen spare and the low account from the
// host-filtered selection. Recheck both bindings before recording a demand.
func applyStandbyQuery(ctx context.Context, tx *sql.Tx, e events.Event, at time.Time) error {
	if at.Sub(e.At) > 10*time.Second {
		return nil
	}
	routing, err := readScheduling(ctx, tx)
	if err != nil {
		return err
	}
	c := routing.Config
	if !c.Enabled || c.EarlySwitchPercent == 0 {
		return nil
	}
	var account Account
	var sourceRaw, targetRaw string
	err = tx.QueryRowContext(ctx, `SELECT t.id,t.auth_index,b.binding,COALESCE(t.quota,''),COALESCE(s.quota,'')
 FROM accounts t JOIN account_bindings b ON b.account_id=t.id
 JOIN accounts s ON s.id=? JOIN account_bindings sb ON sb.account_id=s.id
 WHERE t.id=? AND b.binding=? AND sb.binding=? AND t.status='available' AND s.status='available'
 AND NOT EXISTS(SELECT 1 FROM reset_attempts r WHERE r.account_id=t.id AND r.binding=b.binding AND r.phase IN ('sending','unknown','verifying'))
 AND (SELECT last_success_at FROM inventory_state WHERE singleton=1)>=?`, e.RequestID, e.AccountID, e.Binding, e.SourceBinding, queryStamp(at.Add(-time.Minute))).Scan(&account.ID, &account.AuthIndex, &account.Binding, &targetRaw, &sourceRaw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var source, target quota.Snapshot
	if json.Unmarshal([]byte(sourceRaw), &source) != nil || source.Binding != e.SourceBinding {
		return nil
	}
	remaining, _ := routingFiveHour(source, c.QuotaMaxAgeSeconds, at)
	if remaining == nil || *remaining <= 0 || *remaining > float64(c.StandbyQueryPercent) || routingExhausted(source, c.QuotaMaxAgeSeconds, at) {
		return nil
	}
	if json.Unmarshal([]byte(targetRaw), &target) == nil && target.Binding == account.Binding {
		value, _ := routingFiveHour(target, c.QuotaMaxAgeSeconds, at)
		valid, _ := routingEvidence(target, c.QuotaMaxAgeSeconds, at)
		if value != nil || !valid.IsZero() || routingExhausted(target, c.QuotaMaxAgeSeconds, at) {
			return nil
		}
	}
	settings, err := readQuerySettings(ctx, tx)
	if err != nil {
		return err
	}
	if !settings.Config.Allowed(at) {
		return nil
	}
	// Completed reads with incomplete evidence also get a quiet period.
	timer, ready, err := timerReady(ctx, tx, account, "standby_query", "standby", at, time.Duration(c.QuotaMaxAgeSeconds)*time.Second, standbyReset(target, account.Binding))
	if err != nil || !ready {
		return err
	}
	_, err = queueTimedQuery(ctx, tx, account, QueryPlan{Trigger: "standby_query", Automatic: true}, "standby", timer, at)
	if errors.Is(err, ErrBusy) {
		return nil
	}
	return err
}
