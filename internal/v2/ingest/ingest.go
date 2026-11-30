// Package ingest commits native event batches before acknowledging their watermarks.
package ingest

import (
	"context"
	"sync"
	"time"

	"codex-window-refresh/internal/v2/events"
	"codex-window-refresh/internal/v2/hostlink"
	"codex-window-refresh/internal/v2/store"
)

type Link interface {
	Handshake(context.Context) (hostlink.Hello, error)
	PullEvents(context.Context, string, uint64) (events.Batch, error)
	AckEvents(context.Context, string, uint64) error
}
type Consumer struct {
	Store     *store.Store
	Link      Link
	Inventory interface {
		Accounts(context.Context) ([]store.Account, error)
		Identity(context.Context, store.Account) (store.Account, error)
	}
	lastInventory     time.Time
	inventoryInstance string
	lastStatusCheck   time.Time
	inventoryStatuses map[string]inventoryStatus
	syncOnce          sync.Once
	syncRequests      chan struct{}
}

func (c *Consumer) inventoryRequests() chan struct{} {
	c.syncOnce.Do(func() { c.syncRequests = make(chan struct{}, 1) })
	return c.syncRequests
}

func (c *Consumer) RequestInventorySync() bool {
	if c.Inventory == nil || c.Link == nil || c.Store == nil {
		return false
	}
	if _, ok := c.Link.(interface {
		PublishBindings(context.Context, string, []store.Account) error
	}); !ok {
		return false
	}
	select {
	case c.inventoryRequests() <- struct{}{}:
	default:
	}
	return true
}

func (c *Consumer) Step(ctx context.Context) error {
	_, err := c.step(ctx)
	return err
}
func (c *Consumer) step(ctx context.Context) (bool, error) {
	hello, err := c.Link.Handshake(ctx)
	if err != nil {
		return false, err
	}
	if !hello.Events || hello.HostProcess == "" {
		return false, &protocolError{}
	}
	cursor, err := c.Store.EventCursor(ctx)
	if err != nil {
		return false, err
	}
	after := uint64(0)
	if cursor.Instance == hello.Instance {
		after = cursor.Sequence
	}
	batch, err := c.Link.PullEvents(ctx, hello.Instance, after)
	if err != nil {
		return false, err
	}
	if batch.HostProcess != hello.HostProcess {
		return false, &protocolError{}
	}
	through, err := c.Store.ApplyEvents(ctx, batch)
	if err != nil {
		return false, err
	}
	// A lost acknowledgement is harmless: the next iteration reads the durable
	// cursor, and the native buffer still accepts an idempotent acknowledgement.
	return through < batch.Latest, c.Link.AckEvents(ctx, hello.Instance, through)
}

type protocolError struct{}

func (*protocolError) Error() string { return "bridge_protocol_incompatible" }
func (c *Consumer) Run(ctx context.Context) {
	var inventory sync.WaitGroup
	if c.Inventory != nil {
		inventory.Add(1)
		go func() { defer inventory.Done(); c.inventoryLoop(ctx) }()
	}
	defer inventory.Wait()
	for ctx.Err() == nil {
		step, cancel := context.WithTimeout(ctx, 3*time.Second)
		more, err := c.step(step)
		cancel()
		delay := 200 * time.Millisecond
		if more && err == nil {
			delay = 0
		}
		if err != nil {
			mark, stop := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
			_ = c.Store.EventDisconnected(mark, err.Error())
			stop()
			delay = time.Second
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func (c *Consumer) inventoryLoop(ctx context.Context) {
	requests := c.inventoryRequests()
	requested := false
	for ctx.Err() == nil {
		select {
		case <-requests:
			requested = true
		default:
		}
		refresh, cancel := context.WithTimeout(ctx, 60*time.Second)
		hello, err := c.Link.Handshake(refresh)
		delay := time.Second
		if err == nil && !hello.PassiveQuota {
			err = &protocolError{}
		}
		force := requested || hello.Instance != c.inventoryInstance || time.Since(c.lastInventory) >= store.InventoryRefreshInterval
		if err == nil && (force || time.Since(c.lastStatusCheck) >= store.InventoryStatusRefreshInterval) {
			err = c.checkInventory(refresh, hello.Instance, force)
			if err == nil {
				requested = false
			}
		}
		cancel()
		if err != nil {
			requested = true
			mark, stop := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
			_ = c.Store.InventoryFailed(mark)
			stop()
			delay = 5 * time.Second
		}
		if err == nil {
			delay = time.Second
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		case <-requests:
			timer.Stop()
			requested = true
		}
	}
}

func (c *Consumer) syncInventory(ctx context.Context, instance string) error {
	return c.checkInventory(ctx, instance, true)
}

type inventoryStatus struct {
	authIndex, directoryStatus string
	binding, resolvedStatus    string
}

func (c *Consumer) checkInventory(ctx context.Context, instance string, force bool) error {
	accounts, err := c.Inventory.Accounts(ctx)
	if err != nil {
		return err
	}
	statuses := make(map[string]inventoryStatus, len(accounts))
	force = force || instance != c.inventoryInstance
	pending := make([]int, 0)
	verified := make(map[string]bool)
	changed := len(accounts) != len(c.inventoryStatuses)
	for i, account := range accounts {
		previous, exists := c.inventoryStatuses[account.ID]
		entry := inventoryStatus{authIndex: account.AuthIndex, directoryStatus: account.Status}
		same := exists && previous.authIndex == account.AuthIndex && previous.directoryStatus == account.Status
		if !force && same && (previous.binding != "" || account.Status == "binding_unavailable") {
			accounts[i].Binding, accounts[i].Status = previous.binding, previous.resolvedStatus
			entry = previous
		} else {
			verified[account.ID] = true
			changed = true
			if account.Status != "binding_unavailable" {
				pending = append(pending, i)
			}
		}
		statuses[account.ID] = entry
	}
	if !force && !changed {
		c.lastStatusCheck = time.Now()
		return nil
	}
	jobs := make(chan int)
	var workers sync.WaitGroup
	for range min(8, len(pending)) {
		workers.Add(1)
		go func() {
			defer workers.Done()
			for i := range jobs {
				read, cancel := context.WithTimeout(ctx, 3*time.Second)
				a, e := c.Inventory.Identity(read, accounts[i])
				cancel()
				if e == nil {
					accounts[i] = a
				} else {
					accounts[i].Binding = ""
					accounts[i].Status = "binding_unavailable"
				}
			}
		}()
	}
	for _, i := range pending {
		select {
		case jobs <- i:
		case <-ctx.Done():
			close(jobs)
			workers.Wait()
			return ctx.Err()
		}
	}
	close(jobs)
	workers.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	for _, account := range accounts {
		entry := statuses[account.ID]
		entry.binding, entry.resolvedStatus = account.Binding, account.Status
		statuses[account.ID] = entry
	}
	if force {
		err = c.Store.SyncInventory(ctx, accounts)
	} else {
		err = c.Store.SyncInventoryChanges(ctx, accounts, verified)
	}
	if err != nil {
		return err
	}
	publisher, ok := c.Link.(interface {
		PublishBindings(context.Context, string, []store.Account) error
	})
	if !ok {
		return &protocolError{}
	}
	if err = publisher.PublishBindings(ctx, instance, accounts); err != nil {
		return err
	}
	c.lastStatusCheck, c.inventoryStatuses = time.Now(), statuses
	if force {
		c.inventoryInstance, c.lastInventory = instance, c.lastStatusCheck
	}
	return nil
}
