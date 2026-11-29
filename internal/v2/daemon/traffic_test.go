package daemon

import (
	"encoding/json"
	"strings"
	"testing"

	"codex-window-refresh/internal/v2/store"
)

func TestTrafficCallerLookupAcceptsOnlyBoundedDigests(t *testing.T) {
	service, _, _ := historyService(t)
	scope := strings.Repeat("a", 64)
	valid := `{"scopes":["` + scope + `"]}`
	response := request(service, "POST", "/api/v2/traffic-callers", valid, "")
	var result struct {
		Instance string   `json:"instance_id"`
		Callers  []string `json:"callers"`
	}
	if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &result) != nil || result.Instance != service.instance || len(result.Callers) != 1 || !strings.HasPrefix(result.Callers[0], "caller-") {
		t.Fatal(response.Code, response.Body.String())
	}
	if response.Header().Get("Cache-Control") != "no-store" || strings.Contains(response.Body.String(), scope) || strings.Contains(response.Body.String(), "salt") {
		t.Fatal("identity material exposed", response.Body.String())
	}
	for _, body := range []string{"", "null", `{}`, `{"scopes":[]}`, `{"scopes":["raw-key"]}`, valid + `{}`, strings.Replace(valid, "}", `,"name":"private-name"}`, 1), `{"scopes":["` + strings.Repeat("b", 6200) + `"]}`} {
		if got := request(service, "POST", "/api/v2/traffic-callers", body, ""); got.Code != 400 {
			t.Fatal("invalid lookup accepted", got.Code, got.Body.String())
		}
	}
	if got := request(service, "POST", "/api/v2/traffic-callers?scope=x", valid, ""); got.Code != 400 {
		t.Fatal(got.Code)
	}
}

func TestTrafficAPIReadOnlyEmptyFiltersAndStaticAssets(t *testing.T) {
	service, db, _ := historyService(t)
	var before, after int
	if err := db.QueryRow("PRAGMA data_version").Scan(&before); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"users", "plugin", "analysis"} {
		response := request(service, "GET", "/api/v2/traffic?kind="+kind+"&limit=7&page=1", "", "")
		var result store.TrafficPage
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &result) != nil || result.InstanceID != service.instance || result.Records == nil || result.Total != 0 || result.Coverage.BaselineComplete {
			t.Fatal(response.Code, response.Body.String())
		}
	}
	for _, query := range []string{"kind=bad", "kind=users&limit=0", "kind=users&limit=101", "page=x", "from=not-a-date", "kind=users&kind=plugin", "unexpected=value", "id=a&request_id=b", "search=%ZZ"} {
		if response := request(service, "GET", "/api/v2/traffic?"+query, "", ""); response.Code != 400 {
			t.Fatal(query, response.Code, response.Body.String())
		}
	}
	if response := request(service, "GET", "/api/v2/traffic?kind=users&id=absent", "", ""); response.Code != 404 {
		t.Fatal(response.Code, response.Body.String())
	}
	if response := request(service, "POST", "/api/v2/traffic", "", ""); response.Code != 404 {
		t.Fatal(response.Code)
	}
	for _, asset := range []string{"records.js", "records.css", "presentation.js"} {
		response := request(service, "GET", "/ui/"+asset, "", "")
		if response.Code != 200 || response.Header().Get("X-Content-Type-Options") != "nosniff" {
			t.Fatal(asset, response.Code)
		}
	}
	if err := db.QueryRow("PRAGMA data_version").Scan(&after); err != nil || before != after {
		t.Fatal("read changed state or sent model", before, after, err)
	}
}

func TestCompactPluginListLoadsResponseTextOnlyInDetail(t *testing.T) {
	service, db, source := historyService(t)
	if _, err := db.Exec(`INSERT INTO wake_jobs(id,account_id,auth_index,binding,reason,cycle,phase,scheduled_at,created_at,updated_at)
 VALUES('job','account','idx','binding','manual','cycle','unknown','now','now','now');
 INSERT INTO wake_responses VALUES('job','{"stage":"read","http_status":200,"error_message":"fixture_error","response_text":"fixture_body"}')`); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{"type=list", "id=wake-job"} {
		response := request(service, "GET", "/api/v2/traffic?kind=plugin&"+query, "", "")
		var page store.TrafficPage
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &page) != nil || len(page.Records) != 1 {
			t.Fatal(response.Code, response.Body.String())
		}
		record := page.Records[0]
		if record.Response == nil || record.Response.HTTPStatus != 200 || record.Stage != "read" || record.AttemptCount != 1 {
			t.Fatal("lost response metadata", record)
		}
		if query == "type=list" && (strings.Contains(response.Body.String(), "fixture_error") || strings.Contains(response.Body.String(), "fixture_body") || page.Summary.Unknown != 1) {
			t.Fatal("list must send counts and defer response text", page)
		}
		if query != "type=list" && (record.Response.ResponseText != "fixture_body" || record.Response.ErrorMessage != "fixture_error") {
			t.Fatal("missing detail", record.Response)
		}
	}
	assertNoWakeReadsOrSends(t, source)
}
