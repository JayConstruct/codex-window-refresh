package store

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"codex-window-refresh/internal/v2/events"
)

func BenchmarkOverviewRefresh(b *testing.B) {
	for _, n := range []int{100, 1000, 5000} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			s, err := Open(filepath.Join(b.TempDir(), "state"))
			if err != nil {
				b.Fatal(err)
			}
			b.Cleanup(func() { s.Close() })
			ctx := context.Background()
			if err := s.SyncInventory(ctx, inventoryAccounts(n)); err != nil {
				b.Fatal(err)
			}
			raw, err := json.Marshal(dashboardSnapshot(time.Now().UTC()))
			if err != nil {
				b.Fatal(err)
			}
			if _, err = s.db.Exec("UPDATE accounts SET quota=?", string(raw)); err != nil {
				b.Fatal(err)
			}
			if _, err = s.Overview(ctx); err != nil {
				b.Fatal(err)
			}
			b.ReportAllocs()
			b.ResetTimer()
			for range b.N {
				o, err := s.Overview(ctx)
				if err != nil || o.Dashboard.Total != n {
					b.Fatal(o.Dashboard.Total, err)
				}
			}
		})
	}
}

func BenchmarkTrafficSearch(b *testing.B) {
	s := trafficBenchmarkStore(b)
	_, err := s.db.Exec(`INSERT INTO traffic_attempts(id,bridge_instance,request_id,executed,reason,created_at,updated_at,data)
	VALUES ('early','bridge','r25000',1,'early_reason','00','00','{"id":"early","executed":true,"reason":"early_reason"}')`)
	if err != nil {
		b.Fatal(err)
	}
	for _, tc := range []struct {
		term  string
		total int
	}{{"missing_reason", 0}, {"early_reason", 1}} {
		b.Run(tc.term, func(b *testing.B) {
			b.ReportAllocs()
			for range b.N {
				s.trafficListCache = nil
				p, err := s.Traffic(context.Background(), TrafficFilter{Kind: "users", ListOnly: true, Search: tc.term})
				if err != nil || p.Total != tc.total {
					b.Fatal(p.Total, err)
				}
			}
		})
	}
}

func BenchmarkActivityCompletionBatch(b *testing.B) {
	s, err := Open(filepath.Join(b.TempDir(), "state"))
	if err != nil {
		b.Fatal(err)
	}
	b.Cleanup(func() { s.Close() })
	_, err = s.db.Exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<8192)
	INSERT INTO activity_requests SELECT 'bridge-one','old'||i,'','','completed','00','00' FROM n`)
	if err != nil {
		b.Fatal(err)
	}
	b.ReportAllocs()
	b.ResetTimer()
	var seq uint64
	for range b.N {
		list := make([]events.Event, 64)
		for i := range list {
			n := seq + uint64(i) + 1
			list[i] = event(n, "completed", fmt.Sprint(n), "", "")
		}
		seq, err = s.ApplyEvents(context.Background(), batch(seq, list...))
		if err != nil {
			b.Fatal(err)
		}
	}
}
