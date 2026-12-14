package quota

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestUsageResetCountIsOptionalAllowlistedAndIndependentlyOrdered(t *testing.T) {
	at := time.Now().UTC()
	raw := `{"rate_limit":{"allowed":true},"rate_limit_reset_credits":{"available_count":2,"credits":[{"access_token":"private-must-not-persist"}]}}`
	initial := normalized(t, raw, "cpa_wham_usage", at, at)
	var q Snapshot
	if json.Unmarshal(initial, &q) != nil || q.ResetCredits == nil || q.ResetCredits.AvailableCount != 2 || q.ResetCredits.Credits != nil || strings.Contains(string(initial), "private") {
		t.Fatal(string(initial))
	}
	newer := normalized(t, `{"rate_limit":{"allowed":true},"rate_limit_reset_credits":{"available_count":0}}`, "cpa_wham_usage", at.Add(time.Second), at.Add(time.Second))
	current, _, err := Merge(initial, newer)
	if err != nil {
		t.Fatal(err)
	}
	// A query that started earlier cannot restore the older count.
	slow := normalized(t, raw, "cpa_wham_usage", at.Add(2*time.Second), at)
	current, _, err = Merge(current, slow)
	if err != nil {
		t.Fatal(err)
	}
	_ = json.Unmarshal(current, &q)
	if q.ResetCredits.AvailableCount != 0 {
		t.Fatal("late count overwrote newer observation")
	}
	for _, field := range []string{``, `,"rate_limit_reset_credits":null`, `,"rate_limit_reset_credits":{}`, `,"rate_limit_reset_credits":{"available_count":-1}`, `,"rate_limit_reset_credits":{"available_count":"2"}`} {
		partial := normalized(t, `{"rate_limit":{"allowed":true}`+field+`}`, "cpa_wham_usage", at.Add(3*time.Second), at.Add(3*time.Second))
		var p Snapshot
		_ = json.Unmarshal(partial, &p)
		if p.ResetCredits != nil {
			t.Fatal("missing or invalid count guessed", string(partial))
		}
		current, _, err = Merge(current, partial)
		if err != nil {
			t.Fatal(err)
		}
		_ = json.Unmarshal(current, &q)
		if q.ResetCredits == nil || q.ResetCredits.AvailableCount != 0 {
			t.Fatal("partial observation erased count")
		}
	}
	q.Binding = "replacement"
	q.ResetCredits = nil
	q.Fields = nil
	replacement, _ := json.Marshal(q)
	result, _, err := Merge(current, replacement)
	if err != nil {
		t.Fatal(err)
	}
	var changed Snapshot
	_ = json.Unmarshal(result, &changed)
	if changed.ResetCredits != nil {
		t.Fatal("replacement inherited reset credits")
	}
}

func TestPassiveResetCountsAreIndependentAndCannotRefreshWindowEvidence(t *testing.T) {
	at := time.Now().UTC()
	initial := normalized(t, `{"rate_limit":{"allowed":true,"primary_window":{"used_percent":20,"window_minutes":300,"reset_after_seconds":3000}}}`, "cpa_wham_usage", at, at)
	for _, raw := range []string{`{"rate_limit_reset_credits":{"available_count":2,"credentials":"never-save"}}`, `{"rateLimitResetCredits":{"availableCount":2,"credits":[{"access_token":"never-save"}]}}`} {
		incoming := normalized(t, raw, "cpa_websocket_quota", at.Add(time.Second), at.Add(time.Second))
		merged, changed, err := Merge(initial, incoming)
		var q Snapshot
		if err != nil || !changed || json.Unmarshal(merged, &q) != nil || q.ResetCredits == nil || q.ResetCredits.AvailableCount != 2 || strings.Contains(string(merged), "never-save") {
			t.Fatal(string(merged), err)
		}
		if q.Fields["five_hour"].ObservedAt != at || q.Fields["reset_credits"].Source != "cpa_websocket_quota" {
			t.Fatal("count refreshed quota windows", q.Fields)
		}
	}
	for _, raw := range []string{`{"rate_limit_reset_credits":{"available_count":-1}}`, `{"rate_limit_reset_credits":{"available_count":2,"availableCount":3}}`, `{"rate_limit_reset_credits":{"available_count":2},"rateLimitResetCredits":{"availableCount":3}}`} {
		if _, err := Normalize([]byte(raw), nil, "binding", "cpa_websocket_quota", at, at); err == nil {
			t.Fatal("invalid count accepted", raw)
		}
	}
}

func normalized(t *testing.T, raw, source string, at, start time.Time) []byte {
	t.Helper()
	s, e := Normalize([]byte(raw), nil, "binding", source, at, start)
	if e != nil {
		t.Fatal(e)
	}
	b, _ := json.Marshal(s)
	return b
}
func TestPartialEvidenceAndSlowQueryKeepFieldBoundaries(t *testing.T) {
	at := time.Now().UTC()
	full := `{"rate_limit":{"allowed":true,"primary_window":{"used_percent":20,"window_minutes":300,"reset_after_seconds":3000},"secondary_window":{"used_percent":30,"window_minutes":10080,"reset_after_seconds":30000}}}`
	initial := normalized(t, full, "cpa_wham_usage", at, at.Add(-time.Second))
	partial := normalized(t, `{"rate_limits":{"primary":{"used_percent":40,"window_minutes":300,"reset_after_seconds":2900}}}`, "cpa_websocket_quota", at.Add(time.Second), at.Add(time.Second))
	merged, changed, err := Merge(initial, partial)
	if err != nil || !changed {
		t.Fatal(err)
	}
	// This query finishes later, but began before the execution event.
	slow := normalized(t, full, "cpa_wham_usage", at.Add(2*time.Second), at)
	final, _, err := Merge(merged, slow)
	if err != nil {
		t.Fatal(err)
	}
	var s Snapshot
	if json.Unmarshal(final, &s) != nil || s.FiveHour.Remaining.Value != 60 || s.Weekly.Remaining.Value != 70 || s.Fields["weekly"].Source != "cpa_wham_usage" || s.Fields["five_hour"].Source != "cpa_websocket_quota" {
		t.Fatal(string(final))
	}
	if s.Fields["weekly"].ObservedAt.Equal(s.Fields["five_hour"].ObservedAt) {
		t.Fatal("absent field gained freshness")
	}
	if s.FiveHour.ResetAfterSeconds == nil || *s.FiveHour.ResetAfterSeconds != 2900 || s.Weekly.ResetAfterSeconds == nil || *s.Weekly.ResetAfterSeconds != 30000 {
		t.Fatal("reported countdown did not survive normalization and field merge")
	}
	repeated, changed, err := Merge(final, partial)
	if err != nil || changed || string(repeated) != string(final) {
		t.Fatal("replayed event changed evidence")
	}
}
func TestMissingFieldsCanArriveOutOfOrderAndReplacedBindingDropsOldFields(t *testing.T) {
	at := time.Now().UTC()
	recent := normalized(t, `{"rate_limit":{"allowed":true}}`, "cpa_response_headers", at, at)
	earlier := normalized(t, `{"rate_limit":{"primary":{"used_percent":10,"window_minutes":300,"reset_after_seconds":3000}}}`, "cpa_wham_usage", at.Add(-time.Second), at.Add(-2*time.Second))
	merged, changed, err := Merge(recent, earlier)
	if err != nil || !changed {
		t.Fatal(err)
	}
	var incoming Snapshot
	_ = json.Unmarshal(recent, &incoming)
	incoming.Binding = "replacement"
	raw, _ := json.Marshal(incoming)
	replaced, _, err := Merge(merged, raw)
	if err != nil {
		t.Fatal(err)
	}
	var s Snapshot
	_ = json.Unmarshal(replaced, &s)
	if s.FiveHour != nil {
		t.Fatal("replacement inherited window")
	}
}
func TestHeadersRejectConflictsAndNormalizeOnlyAllowedFields(t *testing.T) {
	at := time.Now().UTC()
	h := http.Header{"X-Codex-Allowed": {"true"}, "Authorization": {"private"}}
	s, err := Normalize(nil, h, "binding", "cpa_response_headers", at, at)
	if err != nil || s.Permission == nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(s)
	var decoded map[string]any
	_ = json.Unmarshal(raw, &decoded)
	if _, ok := decoded["Authorization"]; ok {
		t.Fatal("credentials persisted")
	}
	h["x-codex-allowed"] = []string{"false"}
	if _, err = Normalize(nil, h, "binding", "cpa_response_headers", at, at); err == nil {
		t.Fatal("ambiguous headers accepted")
	}
}

func TestProPlanFollowsQueryOrderAndBinding(t *testing.T) {
	at := time.Now().UTC()
	const usage = "cpa_wham_usage"
	current := normalized(t, `{"planType":"Pro","rate_limit":{"allowed":true}}`, usage, at, at)
	merge := func(raw []byte, want string) {
		t.Helper()
		next, _, err := Merge(current, raw)
		var q Snapshot
		if err != nil || json.Unmarshal(next, &q) != nil || q.PlanType != want || strings.Contains(string(next), "private") {
			t.Fatalf("got %s, want plan %q, err=%v", next, want, err)
		}
		current = next
	}
	later := at.Add(time.Second)
	merge(normalized(t, `{"rate_limit":{"allowed":false}}`, "cpa_websocket_quota", later, later), "pro")
	const other = `{"plan_type":"private","rate_limit":{"allowed":true}}`
	merge(normalized(t, other, usage, later, at.Add(-time.Second)), "pro")
	merge(normalized(t, other, usage, later, later), "other")
	event := normalized(t, `{"rate_limit":{"allowed":true}}`, "cpa_websocket_quota", later, later)
	merge([]byte(strings.Replace(string(event), `"binding":"binding"`, `"binding":"new"`, 1)), "")
}

func TestWeeklyProPlanVariants(t *testing.T) {
	at := time.Now().UTC()
	for plan, want := range map[string]string{
		"pro": "pro", "ProLite": "pro", "promax": "pro", " PRO ": "pro",
		"Pro 10x": "pro", "pro10x": "pro", "pro_10x": "pro", "PRO-10X": "pro", "Pro 10×": "pro",
		"plus": "other", "free": "other", "enterprise": "other", "professional": "other", "pro10x-trial": "other",
		"": "",
	} {
		t.Run(plan, func(t *testing.T) {
			raw := `{"plan_type":"` + plan + `","rate_limit":{"allowed":true,"primary_window":{"limit_window_seconds":604800,"used_percent":15,"reset_after_seconds":1200},"secondary_window":null}}`
			q, err := Normalize([]byte(raw), nil, "binding", "cpa_wham_usage", at, at)
			if err != nil || q.PlanType != want || q.FiveHour != nil || q.Weekly == nil {
				t.Fatalf("plan=%q want=%q err=%v", q.PlanType, want, err)
			}
		})
	}
}
