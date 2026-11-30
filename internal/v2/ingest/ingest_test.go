package ingest

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"codex-window-refresh/internal/v2/events"
	"codex-window-refresh/internal/v2/hostlink"
	"codex-window-refresh/internal/v2/store"
)

type requestedInventory struct {
	accountCalls  atomic.Int32
	identityCalls atomic.Int32
}

func (inventory *requestedInventory) Accounts(context.Context) ([]store.Account, error) {
	inventory.accountCalls.Add(1)
	return []store.Account{{ID: "account", AuthIndex: "index", Status: "available"}}, nil
}

func (inventory *requestedInventory) Identity(_ context.Context, account store.Account) (store.Account, error) {
	inventory.identityCalls.Add(1)
	account.Binding = "identity-proof"
	return account, nil
}

type requestedLink struct {
	fixtureLink
	published chan []store.Account
}

func (*requestedLink) Handshake(context.Context) (hostlink.Hello, error) {
	return hostlink.Hello{Instance: "bridge", PassiveQuota: true}, nil
}

func (link *requestedLink) PublishBindings(_ context.Context, _ string, accounts []store.Account) error {
	link.published <- accounts
	return nil
}

func TestRequestedInventorySyncWakesBackgroundLoopAndPreservesIdentityProof(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	link := &requestedLink{published: make(chan []store.Account, 4)}
	inventory := &requestedInventory{}
	consumer := &Consumer{Store: st, Link: link, Inventory: inventory, lastInventory: time.Now(), inventoryInstance: "bridge", lastStatusCheck: time.Now()}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); consumer.inventoryLoop(ctx) }()
	defer func() { cancel(); <-done }()
	select {
	case <-link.published:
		t.Fatal("fresh inventory refreshed without a request")
	case <-time.After(50 * time.Millisecond):
	}
	if !consumer.RequestInventorySync() {
		t.Fatal("supported inventory request rejected")
	}
	select {
	case accounts := <-link.published:
		if len(accounts) != 1 || accounts[0].Binding != "identity-proof" || inventory.identityCalls.Load() != 1 || inventory.accountCalls.Load() != 1 {
			t.Fatal("refresh skipped identity proof", accounts)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("request did not wake inventory loop")
	}
	view, err := st.Overview(context.Background())
	if err != nil || view.Inventory.Status != "ready" || view.Inventory.LastSuccessAt == "" {
		t.Fatal(view, err)
	}
}

func TestInventoryRequestsCoalesceAndUnsupportedRequestsFail(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	for _, consumer := range []*Consumer{{}, {Store: st, Link: &fixtureLink{}, Inventory: inventoryFixture{}}} {
		if consumer.RequestInventorySync() {
			t.Fatal("unsupported consumer returned successful queue receipt")
		}
	}
	consumer := &Consumer{Store: st, Link: &requestedLink{}, Inventory: inventoryFixture{}}
	for range 100 {
		if !consumer.RequestInventorySync() {
			t.Fatal("request failed")
		}
	}
	if len(consumer.inventoryRequests()) != 1 {
		t.Fatal("requests were not bounded and coalesced")
	}
}

func TestInventoryUpdatesWithoutPageOrRequestAfterBackgroundInterval(t *testing.T) {
	st, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	link := &requestedLink{published: make(chan []store.Account, 1)}
	consumer := &Consumer{Store: st, Link: link, Inventory: &requestedInventory{}, lastInventory: time.Now().Add(-31 * time.Second), inventoryInstance: "bridge"}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); consumer.inventoryLoop(ctx) }()
	defer func() { cancel(); <-done }()
	select {
	case <-link.published:
	case <-time.After(2 * time.Second):
		t.Fatal("background sync depended on an open page")
	}
}

type changingStatusInventory struct {
	disabled atomic.Bool
}

func (inventory *changingStatusInventory) Accounts(context.Context) ([]store.Account, error) {
	status := "available"
	if inventory.disabled.Load() {
		status = "disabled"
	}
	return []store.Account{{ID: "account", AuthIndex: "index", Status: status}}, nil
}

func (*changingStatusInventory) Identity(_ context.Context, account store.Account) (store.Account, error) {
	account.Binding = "identity-proof"
	return account, nil
}

func TestBackgroundStatusSyncUpdatesAndRestoresDisabledAccountsWithoutAPage(t *testing.T) {
	storage, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer storage.Close()
	link := &requestedLink{published: make(chan []store.Account, 4)}
	inventory := &changingStatusInventory{}
	consumer := &Consumer{Store: storage, Link: link, Inventory: inventory}
	if err := consumer.syncInventory(context.Background(), "bridge"); err != nil {
		t.Fatal(err)
	}
	<-link.published
	inventory.disabled.Store(true)
	consumer.lastStatusCheck = time.Now().Add(-store.InventoryStatusRefreshInterval - time.Second)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { defer close(done); consumer.inventoryLoop(ctx) }()
	defer func() { cancel(); <-done }()
	for _, disabled := range []bool{true, false} {
		if !disabled {
			inventory.disabled.Store(false)
			if !consumer.RequestInventorySync() {
				t.Fatal("supported sync request rejected")
			}
		}
		select {
		case <-link.published:
		case <-time.After(2 * time.Second):
			t.Fatal("account status waited for a browser or quota query")
		}
		page, err := storage.AccountPage(context.Background(), "", 10, nil)
		if err != nil || len(page.Accounts) != 1 || (page.Accounts[0].Status == "disabled") != disabled || page.Accounts[0].StatusObservedAt == "" {
			t.Fatal(page, err)
		}
		view, err := storage.Overview(context.Background())
		if err != nil || view.Inventory.RefreshIntervalSeconds != 30 || view.Inventory.StatusRefreshIntervalSeconds != 2 || view.Inventory.Status != "ready" {
			t.Fatal(view, err)
		}
	}
}

func TestLightweightStatusChecksOnlyResolveBindingsWhenDirectoryChanges(t *testing.T) {
	storage, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer storage.Close()
	link := &requestedLink{published: make(chan []store.Account, 4)}
	inventory := &requestedInventory{}
	consumer := &Consumer{Store: storage, Link: link, Inventory: inventory}
	ctx := context.Background()
	if err := consumer.syncInventory(ctx, "bridge"); err != nil {
		t.Fatal(err)
	}
	<-link.published
	for range 3 {
		if err := consumer.checkInventory(ctx, "bridge", false); err != nil {
			t.Fatal(err)
		}
	}
	if inventory.accountCalls.Load() != 4 || inventory.identityCalls.Load() != 1 || len(link.published) != 0 {
		t.Fatal("unchanged directory reread credentials or republished bindings")
	}
	// A periodic full check still refreshes credential bindings and heartbeat.
	if err := consumer.syncInventory(ctx, "bridge"); err != nil {
		t.Fatal(err)
	}
	if inventory.identityCalls.Load() != 2 || len(link.published) != 1 {
		t.Fatal("full check skipped identity proof")
	}
}

type fixtureLink struct {
	ackFail      bool
	acknowledged uint64
	ackCalls     int
	afterPull    func()
}

func (*fixtureLink) Handshake(context.Context) (hostlink.Hello, error) {
	return hostlink.Hello{Protocol: 1, Instance: "bridge", HostProcess: "host", ReadOnly: true, Events: true}, nil
}
func (f *fixtureLink) PullEvents(_ context.Context, instance string, after uint64) (events.Batch, error) {
	if f.afterPull != nil {
		f.afterPull()
	}
	b := events.Batch{Instance: instance, HostProcess: "host", After: after, Earliest: 1, Latest: 1, Acknowledged: f.acknowledged}
	if after == 0 {
		b.Events = []events.Event{{Sequence: 1, Kind: "started", RequestID: "r", Identity: "u", At: time.Now()}}
	}
	return b, nil
}
func (f *fixtureLink) AckEvents(_ context.Context, _ string, through uint64) error {
	f.ackCalls++
	if f.ackFail {
		f.ackFail = false
		return errors.New("lost acknowledgement")
	}
	f.acknowledged = through
	return nil
}
func TestLostAckUsesDurableCursorAndDoesNotDuplicateActivity(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	link := &fixtureLink{ackFail: true}
	consumer := Consumer{Store: s, Link: link}
	if err = consumer.Step(context.Background()); err == nil {
		t.Fatal("ack failure hidden")
	}
	c, _ := s.EventCursor(context.Background())
	if c.Sequence != 1 {
		t.Fatal("cursor not durable before ack")
	}
	if err = consumer.Step(context.Background()); err != nil {
		t.Fatal(err)
	}
	overview, _ := s.Overview(context.Background())
	if link.acknowledged != 1 || overview.Activity.ActiveRequests != 1 || overview.Activity.RecentUsers != 1 {
		raw, _ := json.Marshal(overview)
		t.Fatal(string(raw))
	}
}
func TestFailedCommitNeverAcknowledgesNativeBuffer(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	link := &fixtureLink{afterPull: func() { _ = s.Close() }}
	if err = (&Consumer{Store: s, Link: link}).Step(context.Background()); err == nil {
		t.Fatal("closed storage accepted event")
	}
	if link.ackCalls != 0 {
		t.Fatal("acknowledged uncommitted events")
	}
}

type inventoryFixture struct{}

func (inventoryFixture) Accounts(context.Context) ([]store.Account, error) {
	return []store.Account{{ID: "good", AuthIndex: "good", Status: "available"}, {ID: "bad", AuthIndex: "bad", Status: "available"}}, nil
}
func (inventoryFixture) Identity(_ context.Context, a store.Account) (store.Account, error) {
	if a.ID == "bad" {
		return a, errors.New("unreadable")
	}
	a.Binding = "digest"
	return a, nil
}

type publishingLink struct {
	fixtureLink
	store     *store.Store
	published bool
}

func (p *publishingLink) PublishBindings(ctx context.Context, instance string, accounts []store.Account) error {
	page, err := p.store.AccountPage(ctx, "", 10, nil)
	if err != nil {
		return err
	}
	if len(page.Accounts) != 2 {
		return errors.New("published before commit")
	}
	for _, a := range accounts {
		if a.ID == "bad" && a.Status != "binding_unavailable" {
			return errors.New("bad account contaminated inventory")
		}
	}
	p.published = true
	return nil
}
func TestBindingInventoryIsCommittedBeforeNativePublicationAndBadAccountIsIsolated(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	link := &publishingLink{store: s}
	consumer := &Consumer{Store: s, Link: link, Inventory: inventoryFixture{}}
	if err = consumer.syncInventory(context.Background(), "bridge"); err != nil {
		t.Fatal(err)
	}
	if !link.published {
		t.Fatal("bindings not published")
	}
	view, err := s.Overview(context.Background())
	if err != nil || view.Inventory.Status != "ready" {
		t.Fatal(view, err)
	}
}

type partialInventory struct {
	accounts []store.Account
	calls    atomic.Int32
	fail     string
}

func (f *partialInventory) Accounts(context.Context) ([]store.Account, error) {
	return append([]store.Account(nil), f.accounts...), nil
}
func (f *partialInventory) Identity(_ context.Context, a store.Account) (store.Account, error) {
	f.calls.Add(1)
	if a.ID == f.fail {
		return a, errors.New("unavailable")
	}
	a.Binding = "proof-" + a.AuthIndex
	return a, nil
}

func TestPartialInventoryRetriesFailedBindingsAndKeepsFullVerificationDeadline(t *testing.T) {
	s, err := store.Open(filepath.Join(t.TempDir(), "state"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	inv := &partialInventory{accounts: []store.Account{{ID: "a", AuthIndex: "1", Status: "available"}, {ID: "b", AuthIndex: "2", Status: "available"}}, fail: "b"}
	link := &requestedLink{published: make(chan []store.Account, 1)}
	c := Consumer{Store: s, Link: link, Inventory: inv}
	check := func(instance string, force bool, calls int32) []store.Account {
		t.Helper()
		if err := c.checkInventory(context.Background(), instance, force); err != nil {
			t.Fatal(err)
		}
		if n := inv.calls.Swap(0); n != calls {
			t.Fatalf("identity reads %d, want %d", n, calls)
		}
		select {
		case got := <-link.published:
			return got
		default:
			t.Fatal("missing binding snapshot")
			return nil
		}
	}
	check("bridge", true, 2)
	full := c.lastInventory
	inv.fail = ""
	got := check("bridge", false, 1)
	if len(got) != 2 || got[0].Binding != "proof-1" || got[1].Binding != "proof-2" {
		t.Fatal(got)
	}
	inv.accounts[1].AuthIndex = "3"
	got = check("bridge", false, 1)
	if got[1].Binding != "proof-3" || c.lastInventory != full {
		t.Fatal(got, c.lastInventory)
	}
	inv.accounts = inv.accounts[:1]
	got = check("bridge", false, 0)
	if len(got) != 1 || got[0].Binding != "proof-1" {
		t.Fatal(got)
	}
	check("new-bridge", false, 1)
}
