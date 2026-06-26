import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { WritableSignal } from '@angular/core';
import { ManagerSchedule } from './schedule';
import { APP_TEST_PROVIDERS } from '../../../../test-setup';
import { filterShifts } from '../../../core/utils/schedule.utils';
import type { ShiftStatusFilter } from '../../../core/utils/schedule.utils';
import type { Shift } from '../../../core/models/shift.model';

/** Minimal Shift factory — only the fields filterShifts inspects. */
function makeShift(overrides: Partial<Shift>): Shift {
  return {
    shift_id: 's1',
    org_id: 'org1',
    manager_id: 'm1',
    employee_id: 'e1',
    employee_name: 'Alice',
    location_id: 'l1',
    location_name: 'Main',
    date: '2026-06-01',
    start_time: '09:00',
    end_time: '17:00',
    type: 'morning',
    status: 'published',
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

describe('ManagerSchedule component', () => {
  let component: ManagerSchedule;
  let fixture: ComponentFixture<ManagerSchedule>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ManagerSchedule],
      providers: APP_TEST_PROVIDERS,
    }).compileComponents();

    fixture = TestBed.createComponent(ManagerSchedule);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  /**
   * Verifies that clicking an amber shift chip (employee_id === '') routes to
   * openFillShiftViewForExistingShift, not openEditModal.  Story #360 requirement.
   */
  it('openShiftAction calls openFillShiftViewForExistingShift for unassigned shift', () => {
    const unassigned = makeShift({ shift_id: 'amber-1', employee_id: '' });
    // Cast to any-shaped object to spy on protected methods without TS access errors.
    const comp = component as unknown as Record<string, (s: Shift) => void>;
    const fillSpy = vi.spyOn(comp, 'openFillShiftViewForExistingShift');
    const editSpy = vi.spyOn(comp, 'openEditModal');
    comp['openShiftAction'](unassigned);
    expect(fillSpy).toHaveBeenCalledWith(unassigned);
    expect(editSpy).not.toHaveBeenCalled();
  });

  /**
   * Verifies that clicking an assigned shift chip still routes to openEditModal.
   * Story #360 requirement — ensures the dispatcher doesn't break the existing path.
   */
  it('openShiftAction calls openEditModal for an assigned shift', () => {
    const assigned = makeShift({ shift_id: 'assigned-1', employee_id: 'emp-99' });
    const comp = component as unknown as Record<string, (s: Shift) => void>;
    const fillSpy = vi.spyOn(comp, 'openFillShiftViewForExistingShift');
    const editSpy = vi.spyOn(comp, 'openEditModal');
    comp['openShiftAction'](assigned);
    expect(editSpy).toHaveBeenCalledWith(assigned);
    expect(fillSpy).not.toHaveBeenCalled();
  });
});

/**
 * Unit + template tests for the `canGenerateDraft` computed signal (Story #364).
 *
 * Strategy
 * --------
 * - Derive "current month" from the real system clock at suite start time so the
 *   tests remain valid regardless of when CI runs — no fake timers needed.
 *   The signal computes `new Date()` at call time; because tests run in < 1 s
 *   this is stable within a run.  If the test suite somehow straddles midnight
 *   on a month boundary the worst outcome is one flake — acceptable, and far
 *   better than the `whenStable()` deadlocks that fake timers cause with Angular.
 * - "Past" months are constructed by subtracting from the current month index.
 * - "Future" months are constructed by adding to the current month index.
 * - Access the protected `currentDate` WritableSignal via the same
 *   `as unknown as Record` cast pattern already used in this file.
 * - After mutating the signal, call fixture.detectChanges() to flush the @if
 *   control flow block and re-query the DOM.
 * - Assert button ABSENCE via querySelector returning null (not just disabled).
 * - Assert button PRESENCE by confirming the element exists in the DOM.
 *
 * Randomised pool
 * ---------------
 * PAST_OFFSETS and FUTURE_OFFSETS are pools of month offsets from "now".
 * Each test run picks one entry seeded by Math.floor(Date.now() / 30000) so
 * the selection rotates every 30 s in CI and is stable within a single run.
 * On failure the console.info line prints the exact year/month used so the run
 * can be reproduced by hard-coding that pair.
 */
describe('canGenerateDraft — signal and DOM gate (Story #364)', () => {
  // Capture "now" once at suite load time — avoids fake-timer issues with Angular's whenStable().
  const NOW_REAL = new Date();
  const NOW_YEAR = NOW_REAL.getFullYear();
  const NOW_MONTH = NOW_REAL.getMonth(); // 0-based

  /**
   * Build a Date set to the first of a month offset from now.
   * offset = 0  → current month
   * offset < 0  → past month
   * offset > 0  → future month
   * Handles year rollover correctly via Date arithmetic.
   */
  function monthOffset(offset: number): Date {
    const d = new Date(NOW_YEAR, NOW_MONTH + offset, 1);
    return d;
  }

  // Pools of offsets from "now".  Negative = past, positive = future.
  const PAST_OFFSETS: number[] = [-1, -2, -6, -12, -24, -77]; // one month ago → 77 months ago
  const FUTURE_OFFSETS: number[] = [1, 2, 6, 12, 18, 19]; // one month ahead → 19 months ahead

  const seed = Math.floor(Date.now() / 30000);

  let comp: ManagerSchedule;
  let fixture: ComponentFixture<ManagerSchedule>;

  /** Cast component to access the protected currentDate WritableSignal. */
  function setSelectedDate(d: Date): void {
    (comp as unknown as Record<string, WritableSignal<Date>>)['currentDate'].set(d);
  }

  /** Force the loading state off and clear error so the schedule body renders. */
  function revealScheduleBody(): void {
    (comp as unknown as Record<string, WritableSignal<boolean>>)['loading'].set(false);
    (comp as unknown as Record<string, WritableSignal<string | null>>)['error'].set(null);
    fixture.detectChanges();
  }

  /** Read the protected canGenerateDraft computed signal's current value. */
  function canGenerateDraft(): boolean {
    return (comp as unknown as Record<string, () => boolean>)['canGenerateDraft']();
  }

  /** Query the generate-draft button element from the live DOM. */
  function queryGenerateButton(): Element | null {
    return fixture.nativeElement.querySelector('[data-testid="generate-draft"]');
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ManagerSchedule],
      providers: APP_TEST_PROVIDERS,
    }).compileComponents();

    fixture = TestBed.createComponent(ManagerSchedule);
    comp = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    // Reveal the schedule body by forcing loading=false; the @if (loading()) spinner
    // would otherwise hide all schedule content including the generate-draft button.
    revealScheduleBody();
  });

  // ── Signal unit tests (no DOM) ────────────────────────────────────────────────

  it('returns false for deep past — 77 months before current month', () => {
    setSelectedDate(monthOffset(-77));
    expect(canGenerateDraft()).toBe(false);
  });

  it('returns false for one month before current', () => {
    setSelectedDate(monthOffset(-1));
    expect(canGenerateDraft()).toBe(false);
  });

  it('returns false for the current month', () => {
    setSelectedDate(monthOffset(0));
    expect(canGenerateDraft()).toBe(false);
  });

  it('returns false for last day of current month (YYYY-MM comparison — day is irrelevant)', () => {
    // Confirm the implementation does not accidentally treat a late-in-month date as "future".
    const lastDayOfCurrentMonth = new Date(NOW_YEAR, NOW_MONTH + 1, 0); // day 0 of next month = last day of current
    setSelectedDate(lastDayOfCurrentMonth);
    expect(canGenerateDraft()).toBe(false);
  });

  it('returns true for one month ahead of current', () => {
    setSelectedDate(monthOffset(1));
    expect(canGenerateDraft()).toBe(true);
  });

  it('returns true for 12 months ahead (year boundary)', () => {
    setSelectedDate(monthOffset(12));
    expect(canGenerateDraft()).toBe(true);
  });

  it('returns true for 19 months ahead (far future)', () => {
    setSelectedDate(monthOffset(19));
    expect(canGenerateDraft()).toBe(true);
  });

  it('year-rollover boundary: month index wraps correctly across year boundary', () => {
    // Add enough months to cross into the next calendar year regardless of current month.
    const crossesYearBoundary = monthOffset(NOW_MONTH >= 6 ? 8 : 14);
    setSelectedDate(crossesYearBoundary);
    const result = canGenerateDraft();
    console.info(
      'canGenerateDraft year-rollover — selected date:',
      crossesYearBoundary.toISOString().slice(0, 7),
    );
    expect(result).toBe(true);
  });

  it('randomised past offset from pool — signal returns false', () => {
    const offset = PAST_OFFSETS[seed % PAST_OFFSETS.length];
    const d = monthOffset(offset);
    console.info('canGenerateDraft signal (past) — selected input:', d.toISOString().slice(0, 7));
    setSelectedDate(d);
    expect(canGenerateDraft()).toBe(false);
  });

  it('randomised future offset from pool — signal returns true', () => {
    const offset = FUTURE_OFFSETS[seed % FUTURE_OFFSETS.length];
    const d = monthOffset(offset);
    console.info('canGenerateDraft signal (future) — selected input:', d.toISOString().slice(0, 7));
    setSelectedDate(d);
    expect(canGenerateDraft()).toBe(true);
  });

  // ── Template DOM tests — @if gate ────────────────────────────────────────────

  it('button is ABSENT from the DOM when selected month is deep past', () => {
    setSelectedDate(monthOffset(-77));
    fixture.detectChanges();
    expect(queryGenerateButton()).toBeNull();
  });

  it('button is ABSENT from the DOM for one month before current', () => {
    setSelectedDate(monthOffset(-1));
    fixture.detectChanges();
    expect(queryGenerateButton()).toBeNull();
  });

  it('button is ABSENT from the DOM when selected month is the current month', () => {
    setSelectedDate(monthOffset(0));
    fixture.detectChanges();
    expect(queryGenerateButton()).toBeNull();
  });

  it('button is ABSENT (element not in DOM, not just disabled) — confirms @if removes the node', () => {
    // A [disabled] implementation would leave the element in the DOM.
    // This test confirms it is truly absent by checking for null from querySelector.
    setSelectedDate(monthOffset(0));
    fixture.detectChanges();
    expect(queryGenerateButton()).toBeNull();
  });

  it('button is PRESENT in the DOM for one month ahead', () => {
    setSelectedDate(monthOffset(1));
    fixture.detectChanges();
    expect(queryGenerateButton()).not.toBeNull();
  });

  it('button is PRESENT in the DOM for far-future month (19 months ahead)', () => {
    setSelectedDate(monthOffset(19));
    fixture.detectChanges();
    expect(queryGenerateButton()).not.toBeNull();
  });

  it('button transitions from absent to present when month advances from current to next', () => {
    setSelectedDate(monthOffset(0));
    fixture.detectChanges();
    expect(queryGenerateButton()).toBeNull();

    setSelectedDate(monthOffset(1));
    fixture.detectChanges();
    expect(queryGenerateButton()).not.toBeNull();
  });

  it('button transitions from present to absent when month regresses from future to current', () => {
    setSelectedDate(monthOffset(2));
    fixture.detectChanges();
    expect(queryGenerateButton()).not.toBeNull();

    setSelectedDate(monthOffset(0));
    fixture.detectChanges();
    expect(queryGenerateButton()).toBeNull();
  });

  it('draft-run-counter span is also absent when canGenerateDraft is false (current month)', () => {
    setSelectedDate(monthOffset(0));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="draft-run-counter"]')).toBeNull();
  });

  it('draft-run-counter span is present alongside button when canGenerateDraft is true (future month)', () => {
    setSelectedDate(monthOffset(1));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="draft-run-counter"]')).not.toBeNull();
  });

  it('randomised past offset — button absent from DOM', () => {
    const offset = PAST_OFFSETS[(seed + 1) % PAST_OFFSETS.length];
    const d = monthOffset(offset);
    console.info('canGenerateDraft DOM (past) — selected input:', d.toISOString().slice(0, 7));
    setSelectedDate(d);
    fixture.detectChanges();
    expect(queryGenerateButton()).toBeNull();
  });

  it('randomised future offset — button present in DOM', () => {
    const offset = FUTURE_OFFSETS[(seed + 1) % FUTURE_OFFSETS.length];
    const d = monthOffset(offset);
    console.info('canGenerateDraft DOM (future) — selected input:', d.toISOString().slice(0, 7));
    setSelectedDate(d);
    fixture.detectChanges();
    expect(queryGenerateButton()).not.toBeNull();
  });
});

/**
 * Unit tests for the filterShifts utility — covers the status chip logic
 * introduced in story #333 (simplified in post-#333 revision to Filled/Unfilled).
 * "Filled" means employee_id !== ''; "Unfilled" means employee_id === ''.
 * Kept here because it exercises the same filter paths the manager schedule uses.
 */
describe('filterShifts — status chip logic', () => {
  // Filled: any shift that has an assigned employee
  const filledPublished = makeShift({ shift_id: 's-pub', status: 'published', employee_id: 'e1' });
  const filledDraft = makeShift({ shift_id: 's-draft', status: 'draft', employee_id: 'e1' });

  // Unfilled: any shift where no employee is assigned (regardless of status)
  const unfilledDraft = makeShift({
    shift_id: 's-udraft',
    status: 'draft',
    employee_id: '',
    employee_name: '',
  });
  const unfilledPublished = makeShift({
    shift_id: 's-upub',
    status: 'published',
    employee_id: '',
    employee_name: '',
  });
  const draftFailed = makeShift({
    shift_id: 's-failed',
    status: 'draft_failed',
    employee_id: '',
    employee_name: '',
  });

  const all = [filledPublished, filledDraft, unfilledDraft, unfilledPublished, draftFailed];

  it('should return all shifts when no status chips are selected (All state)', () => {
    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(),
    });
    expect(result.length).toBe(5);
  });

  it('Filled chip returns only shifts with employee_id !== ""', () => {
    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['filled']),
    });
    expect(result).toContain(filledPublished);
    expect(result).toContain(filledDraft);
    expect(result).not.toContain(unfilledDraft);
    expect(result).not.toContain(unfilledPublished);
    expect(result).not.toContain(draftFailed);
    expect(result.length).toBe(2);
  });

  it('Unfilled chip returns all shifts with employee_id === "" regardless of status', () => {
    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['unfilled']),
    });
    expect(result).toContain(unfilledDraft);
    expect(result).toContain(unfilledPublished);
    expect(result).toContain(draftFailed);
    expect(result).not.toContain(filledPublished);
    expect(result).not.toContain(filledDraft);
    expect(result.length).toBe(3);
  });

  it('OR logic — Filled + Unfilled selected shows all shifts', () => {
    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['filled', 'unfilled']),
    });
    expect(result.length).toBe(5);
  });

  it('should combine status chips with other filters using AND logic', () => {
    const result = filterShifts(all, {
      employee: '',
      location: 'l2',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['filled']),
    });
    expect(result.length).toBe(0);
  });

  it('should return all shifts when statusChips is undefined (backward compat)', () => {
    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
    });
    expect(result.length).toBe(5);
  });

  it('Filled chip must NOT match shifts with empty employee_id', () => {
    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['filled']),
    });
    expect(result).not.toContain(unfilledDraft);
    expect(result).not.toContain(unfilledPublished);
    expect(result).not.toContain(draftFailed);
  });

  it('Unfilled chip must NOT match shifts with assigned employees', () => {
    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['unfilled']),
    });
    expect(result).not.toContain(filledPublished);
    expect(result).not.toContain(filledDraft);
  });

  it('status chip + employee filter narrows to shifts matching both (AND, not OR)', () => {
    const result = filterShifts(all, {
      employee: 'e1',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['filled']),
    });
    expect(result).toContain(filledPublished);
    expect(result).toContain(filledDraft);
    expect(result).not.toContain(unfilledDraft);
    expect(result.length).toBe(2);
  });

  it('empty statusChips Set with employee filter still applies employee filter', () => {
    const result = filterShifts(all, {
      employee: 'e1',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(),
    });
    expect(result).toContain(filledPublished);
    expect(result).toContain(filledDraft);
    expect(result).not.toContain(unfilledDraft);
    expect(result).not.toContain(unfilledPublished);
    expect(result).not.toContain(draftFailed);
  });

  it('randomly selected chip returns correct non-empty subset', () => {
    const CHIPS: ShiftStatusFilter[] = ['filled', 'unfilled'];
    const seed = Math.floor(Date.now() / 30000);
    const chip = CHIPS[seed % CHIPS.length];

    const result = filterShifts(all, {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>([chip]),
    });

    expect(result.length).toBeGreaterThan(0);
    if (chip === 'filled') {
      expect(result.every((s) => s.employee_id !== '')).toBe(true);
    } else {
      expect(result.every((s) => s.employee_id === '')).toBe(true);
    }
  });

  it('returns empty array when chips are active but no shifts exist', () => {
    const result = filterShifts([], {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['filled', 'unfilled']),
    });
    expect(result).toEqual([]);
  });

  it('Filled chip returns empty when all shifts are unassigned', () => {
    const result = filterShifts([unfilledDraft, unfilledPublished, draftFailed], {
      employee: '',
      location: '',
      type: '',
      statusChips: new Set<ShiftStatusFilter>(['filled']),
    });
    expect(result).toEqual([]);
  });
});
