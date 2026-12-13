import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apricoBuildCenterOpen, apricoClosedAction } from '../supabase/functions/_shared/aprico-closed.ts';

test('build center closed by default: build, deploy, trial, learning, 領航者版 purchase are refused', () => {
  const was = process.env.APRICO_BUILD_CENTER_OPEN;
  delete process.env.APRICO_BUILD_CENTER_OPEN;
  try {
    assert.equal(apricoBuildCenterOpen(), false);
    for (const action of ['save', 'list', 'deploy_start', 'trial_apply', 'trial_info', 'learning_list', 'payment_create',
      'oaw_build_start', 'oaw_update_apply', 'oaw_lock', 'runtime_key_rotate', 'outward_open', 'sub_plan_next'])
      assert.equal(apricoClosedAction({ action }), true, action);
    assert.equal(apricoClosedAction({ action: 'sub_create', product: 'navigator_month' }), true);
    // 即用版 stays open.
    for (const action of ['sec_status', 'vault_list', 'km_home', 'fq_save', 'ic_shake', 'sv_list', 'sub_status',
      'sub_redeem', 'owner_status', 'broadcast_list', 'config', 'sv_worker'])
      assert.equal(apricoClosedAction({ action }), false, action);
    assert.equal(apricoClosedAction({ action: 'sub_create', product: 'month' }), false);
  } finally {
    if (was !== undefined) process.env.APRICO_BUILD_CENTER_OPEN = was;
  }
});
