import { Check, ChevronLeft, ChevronRight, MessageSquare, Search } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ReasoningEffortDto } from '@remote-codex/shared';

import { translate, useI18n } from '../../i18n';
import { formatReasoningEffortLabel } from './composerUtils';
import { ComposerReasoningSlider } from './ComposerReasoningSlider';
import {
  effortForModelSwitch,
  entryModelGroup,
  hasGroupChanges,
  isCustomSelection,
  modelDisplayName,
  overrideCount,
  resetAllOverrides,
  selectPreset,
  setGroupSelection,
  type ComposerModelPolicyProps,
  type ModelPolicyGroupDto,
  type ModelPolicySelectionDto,
  type ModelPolicyViewDto,
} from './modelPolicy';

/* The group layer inside the existing composer model menu (approved design in
   cloud docs/work-plan/role-model-selection-review.md, with author groups in
   place of individual roles). The model rows, effort slider, heading note and
   menu surface are the composer's own; only the preset/group list and the back
   row are new. */

const ROW =
  'flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--theme-hover)] disabled:cursor-not-allowed disabled:opacity-60';
/** Search and filters appear only for long author group lists. */
const SEARCH_THRESHOLD = 8;

function selectionText(models: ModelPolicyGroupDto['models'], selection: ModelPolicySelectionDto) {
  const name = modelDisplayName(models, selection.model);
  const option = models.find((entry) => entry.model === selection.model);
  // A model without effort metadata has no effort to show; Auto is shown only
  // when the model offers levels and none was chosen deliberately.
  return selection.reasoningEffort === undefined ||
    (selection.reasoningEffort === null && option && option.supportedReasoningEfforts.length === 0)
    ? name
    : `${name} · ${formatReasoningEffortLabel(selection.reasoningEffort)}`;
}

/** Arrow keys move between the menu's rows, as in the other composer menus. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const target = event.target as HTMLElement;
  if (target.closest('.composer-reasoning')) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-policy-row]:not(:disabled)')];
  if (!rows.length) return;
  event.preventDefault();
  const current = rows.indexOf(target);
  const next = current < 0 ? 0 : (current + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
  rows[next]?.focus();
}

function PolicyHeading({ title, queueing, liveModelSwitch, saving, action }: {
  title?: string; queueing: boolean; liveModelSwitch: boolean; saving: boolean; action?: ReactNode;
}) {
  return (
    <div className="composer-model-menu-heading flex items-center justify-between gap-3 px-2 py-1 text-xs text-[var(--theme-fg-muted)]">
      {title ? <span>{title}</span> : null}
      {saving ? (
        <span className="composer-model-menu-note text-[11px]" role="status">{translate('chat.policySaving')}</span>
      ) : queueing ? (
        <span className="composer-model-menu-note text-[11px]">
          {translate(liveModelSwitch ? 'chat.modelSwitchNextCall' : 'chat.modelSwitchNextTurn')}
        </span>
      ) : null}
      {action}
    </div>
  );
}

function PolicyNotices({ policy }: { policy: ComposerModelPolicyProps }) {
  const { view, error, lockedReason, confirmationRequired } = policy;
  return (
    <>
      {confirmationRequired ? (
        <p className="composer-policy-notice" data-tone="warning" role="status">{confirmationRequired}</p>
      ) : null}
      {view?.recovery ? (
        <p className="composer-policy-notice" data-tone="warning" role="status">{view.recovery.message}</p>
      ) : null}
      {lockedReason ? <p className="composer-policy-notice" role="status">{lockedReason}</p> : null}
      {error ? (
        <div className="composer-policy-notice" data-tone="danger" role="alert">
          <span>{error}</span>
          <button type="button" data-policy-row className="composer-policy-link" onClick={policy.onRetry}>
            {translate('chat.retry')}
          </button>
        </div>
      ) : null}
    </>
  );
}

function PresetRows({ view, disabled, onUpdate, confirm }: {
  view: ModelPolicyViewDto; disabled: boolean;
  onUpdate: ComposerModelPolicyProps['onUpdate'];
  /** Re-choosing the current selection is an explicit confirmation. */
  confirm: boolean;
}) {
  return (
    <div className="composer-policy-presets">
      {view.presets.map((preset) => (
        <button key={preset.id} type="button" role="menuitemradio" data-policy-row
          aria-checked={view.presetId === preset.id} disabled={disabled}
          onClick={() => { if (confirm || view.presetId !== preset.id) onUpdate(selectPreset(view, preset.id)); }}
          className={ROW}>
          <span className="composer-policy-row-copy">
            <span className="composer-policy-row-title">{preset.label}</span>
            {preset.description ? <span className="composer-policy-row-detail">{preset.description}</span> : null}
          </span>
          {view.presetId === preset.id ? <Check size={14} className="shrink-0" /> : null}
        </button>
      ))}
    </div>
  );
}

function EntryGroupTag() {
  return <span className="composer-policy-tag composer-policy-entry-tag" data-tone="muted">
    <MessageSquare size={11} aria-hidden="true" />
    {translate('chat.policyEntryChatTag')}
  </span>;
}

function GroupRow({ group, isEntry, onOpen }: {
  group: ModelPolicyGroupDto; isEntry: boolean; onOpen: () => void;
}) {
  const changed = hasGroupChanges(group);
  return (
    <button type="button" role="menuitem" aria-haspopup="menu" data-policy-row data-group-id={group.id}
      data-entry-group={isEntry || undefined} data-overridden={changed || undefined} onClick={onOpen}
      onKeyDown={(event) => { if (event.key === 'ArrowRight') { event.preventDefault(); onOpen(); } }}
      className={`${ROW} composer-policy-group-row`}>
      <span className="composer-policy-row-copy">
        <strong className="composer-policy-row-title">{group.label}</strong>
        {isEntry ? <EntryGroupTag /> : null}
        {group.description ? <span className="composer-policy-row-detail">{group.description}</span> : null}
        <span className="composer-policy-row-detail composer-policy-effective">{selectionText(group.models, group.effectiveSelection)}</span>
      </span>
      <span className="composer-policy-row-status">
        <span className="composer-policy-tag" data-tone={changed ? undefined : 'muted'}>
          {translate(changed ? 'chat.policyCustomTag' : 'chat.policyDefaultTag')}
        </span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-[var(--theme-fg-muted)]" />
      </span>
    </button>
  );
}

function GroupDetail({ view, group, disabled, onUpdate, onBack, onDone, queueing, liveModelSwitch, saving, headingAction }: {
  view: ModelPolicyViewDto; group: ModelPolicyGroupDto; disabled: boolean;
  onUpdate: ComposerModelPolicyProps['onUpdate']; onBack?: () => void; onDone: () => void;
  queueing: boolean; liveModelSwitch: boolean; saving: boolean; headingAction?: ReactNode;
}) {
  const changed = hasGroupChanges(group);
  // A model whose efforts do not include the current one waits for a choice.
  const [pendingModel, setPendingModel] = useState<string | null>(null);
  useEffect(() => setPendingModel(null), [view.revision]);
  const selection = group.effectiveSelection;
  const shownModel = pendingModel ?? selection.model;
  const option = group.models.find((entry) => entry.model === shownModel);
  const supportedEfforts = option?.supportedReasoningEfforts ?? [];
  const defaultEffort = group.defaultSelection.reasoningEffort;
  const markedDefault = shownModel === group.defaultSelection.model ? defaultEffort : undefined;
  const shownEffort = pendingModel ? null : selection.reasoningEffort;
  // Keep the configured effort visible when the gateway supplies no editable choices.
  const shownLevels = ['low', 'medium', 'high', markedDefault, shownEffort].filter(
    (level, index, levels): level is ReasoningEffortDto => level != null && levels.indexOf(level) === index,
  );
  const configuredEfforts = markedDefault || shownEffort
    ? shownLevels.map((reasoningEffort) => ({ reasoningEffort, description: '' }))
    : [];
  const efforts = supportedEfforts.length ? supportedEfforts : configuredEfforts;
  const commit = (model: string, reasoningEffort: ReasoningEffortDto | null) => {
    setPendingModel(null);
    onUpdate(setGroupSelection(view, group.id, { model, reasoningEffort }));
  };
  const backRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { backRef.current?.focus({ preventScroll: true }); }, []);

  return (
    <div className="composer-policy-detail" onKeyDown={(event) => {
      if (onBack && ((event.key === 'ArrowLeft' && !(event.target as HTMLElement).closest('.composer-reasoning')) || event.key === 'Escape')) {
        event.preventDefault(); event.stopPropagation(); onBack();
      }
    }}>
      <div className="composer-policy-nav">
        {onBack ? (
          <button ref={backRef} type="button" data-policy-row onClick={onBack} className="composer-policy-back">
            <ChevronLeft size={14} aria-hidden="true" />{translate('chat.policyGroupsHeading')}
          </button>
        ) : null}
        <button type="button" onClick={onDone} className="composer-policy-done">{translate('chat.policyDone')}</button>
      </div>
      <div className="composer-policy-detail-body">
        {saving || queueing || headingAction ? (
          <PolicyHeading queueing={queueing} liveModelSwitch={liveModelSwitch} saving={saving} action={headingAction} />
        ) : null}
        <div className="composer-policy-title" aria-live="polite">
          <span className="composer-policy-row-title"><strong>{group.label}</strong></span>
          {group.description ? <span>{group.description}</span> : null}
        </div>
        <div className="composer-policy-models">
          <p className="composer-policy-field-heading">{translate('chat.model')}</p>
          <div role="group" aria-label={translate('chat.model')}>
            {group.models.length === 0 ? (
              <p className="composer-policy-notice">{translate('chat.policyNoModels')}</p>
            ) : null}
            {group.models.length === 1 && option ? (
              <p className="composer-policy-single-model">
                <span className="composer-policy-row-title">
                  {option.displayName}
                  {option.model === group.defaultSelection.model ? (
                    <span className="composer-policy-tag" data-tone="muted">{translate('chat.policyGroupDefaultTag')}</span>
                  ) : null}
                </span>
                <Check size={14} className="shrink-0" aria-hidden="true" />
              </p>
            ) : group.models.map((entry) => (
              <button key={entry.id} type="button" role="menuitemradio" data-policy-row
                aria-checked={entry.model === shownModel} disabled={disabled} className={`${ROW} composer-policy-model-row`}
                onClick={() => {
                  if (entry.model === group.defaultSelection.model && entry.model !== shownModel) {
                    setPendingModel(null);
                    onUpdate(setGroupSelection(view, group.id, null));
                    return;
                  }
                  if (entry.model === shownModel && !pendingModel) return;
                  const effort = effortForModelSwitch(entry, selection.reasoningEffort ?? null, group);
                  if (effort === undefined) setPendingModel(entry.model);
                  else commit(entry.model, effort);
                }}>
                <span className="composer-policy-row-title">
                  {entry.displayName}
                  {entry.model === group.defaultSelection.model ? (
                    <span className="composer-policy-tag" data-tone="muted">{translate('chat.policyGroupDefaultTag')}</span>
                  ) : null}
                </span>
                {entry.model === shownModel ? <Check size={14} className="shrink-0" /> : null}
              </button>
            ))}
          </div>
        </div>
        {efforts.length > 0 ? (
          <ComposerReasoningSlider
            key={`${group.id}:${shownModel}`}
            segmented
            efforts={efforts}
            effort={shownEffort}
            defaultEffort={pendingModel ? null : option?.defaultReasoningEffort}
            uncommitted={Boolean(pendingModel)}
            markedDefault={markedDefault}
            disabled={disabled || supportedEfforts.length === 0}
            onCommit={(next) => commit(shownModel, next)}
          />
        ) : option ? (
          <section className="composer-reasoning composer-policy-effort" aria-label={translate('chat.policyReasoningEffort')}>
            <p className="composer-policy-field-heading">{translate('chat.policyReasoningEffort')}</p>
            <p className="composer-policy-row-detail">{translate('chat.policyEffortAutoOnly')}</p>
          </section>
        ) : null}
        <button type="button" data-policy-row className="composer-policy-reset" disabled={disabled || (!changed && !pendingModel)}
          onClick={() => { setPendingModel(null); if (changed) onUpdate(setGroupSelection(view, group.id, null)); }}>
          {translate('chat.policyResetGroup')}
        </button>
      </div>
    </div>
  );
}

export function ComposerModelPolicyMenu({ policy, queueing, liveModelSwitch, onClose }: {
  policy: ComposerModelPolicyProps;
  queueing: boolean;
  liveModelSwitch: boolean;
  onClose: () => void;
}) {
  useI18n();
  const { view, display, status } = policy;
  const saving = status === 'saving';
  const disabled = saving || Boolean(policy.lockedReason) || !view;
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const restoreFocus = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const singleGroup = view?.groups.length === 1 ? view.groups[0] : undefined;
  const openGroup = display === 'groups' ? singleGroup ?? view?.groups.find((group) => group.id === openGroupId) : undefined;

  const back = () => { restoreFocus.current = openGroupId; setOpenGroupId(null); };
  const backOnPop = useRef(back);
  backOnPop.current = back;
  useLayoutEffect(() => {
    if (openGroup || !restoreFocus.current) return;
    const id = restoreFocus.current;
    restoreFocus.current = null;
    [...(listRef.current?.querySelectorAll<HTMLElement>('[data-group-id]') ?? [])]
      .find((row) => row.dataset.groupId === id)?.focus({ preventScroll: true });
  }, [openGroup]);

  // Phones: the system back gesture returns from a group to the list.
  useEffect(() => {
    if (!openGroupId || typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 639px)').matches) return;
    const marker = `composer-policy-${Date.now()}`;
    history.pushState({ ...history.state, composerPolicy: marker }, '');
    const onPop = () => backOnPop.current();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (history.state?.composerPolicy === marker) {
        const state = { ...history.state };
        delete state.composerPolicy;
        history.replaceState(state, '');
      }
    };
  }, [openGroupId]);

  const groups = view?.groups ?? [];
  const entryGroupId = view ? entryModelGroup(view)?.id : undefined;
  const searchable = groups.length > SEARCH_THRESHOLD;
  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => !view ? [] : view.groups.filter((group) => {
    if (!needle) return true;
    return [group.label, group.id, group.description ?? '', modelDisplayName(group.models, group.effectiveSelection.model)]
      .some((value) => value.toLowerCase().includes(needle));
  }).sort((left, right) => {
    const entryOrder = Number(right.id === entryGroupId) - Number(left.id === entryGroupId);
    return entryOrder || Number(hasGroupChanges(right)) - Number(hasGroupChanges(left));
  }), [view, needle, entryGroupId]);

  if (!view) {
    return (
      <div className="composer-model-policy" data-display={display}>
        <PolicyHeading title={translate(display === 'groups' ? 'chat.policyGroups' : 'chat.policyPresets')}
          queueing={queueing} liveModelSwitch={liveModelSwitch} saving={false} />
        {policy.error ? <PolicyNotices policy={policy} /> : (
          <p className="composer-policy-notice" role="status">{translate('chat.policyLoading')}</p>
        )}
      </div>
    );
  }

  const canResetAll = view.presetId !== 'agent-defaults' || overrideCount(view) > 0 || Boolean(policy.confirmationRequired);
  const resetAll = <button type="button" data-policy-row className="composer-policy-reset" disabled={disabled || !canResetAll}
    onClick={() => policy.onUpdate(resetAllOverrides())}>{translate('chat.policyResetAllGroups')}</button>;

  if (openGroup) {
    return (
      <div className="composer-model-policy" data-display={display} data-level="group">
        <PolicyNotices policy={policy} />
        <GroupDetail view={view} group={openGroup} disabled={disabled} onUpdate={policy.onUpdate}
          onBack={singleGroup ? undefined : back} onDone={onClose} queueing={queueing} liveModelSwitch={liveModelSwitch} saving={saving}
          headingAction={singleGroup ? resetAll : null} />
      </div>
    );
  }

  const custom = isCustomSelection(view);
  const saved = overrideCount(view);
  if (display === 'presets') {
    return (
      <div className="composer-model-policy" data-display="presets" onKeyDown={moveFocus}>
        <PolicyHeading title={translate('chat.policyPresets')} queueing={queueing} liveModelSwitch={liveModelSwitch} saving={saving} />
        <PolicyNotices policy={policy} />
        <PresetRows view={view} disabled={disabled} onUpdate={policy.onUpdate} confirm={Boolean(policy.confirmationRequired)} />
        {custom ? (
          <div className="composer-policy-notice" data-tone="info" role="status">
            <strong>{translate('chat.policyCustomActive')}</strong>
            <span>{saved ? translate('chat.policyOverrideCount', { count: saved }) : translate('chat.policyNoOverrides')}</span>
            <span>{translate('chat.policyCustomActiveHint')}</span>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div ref={listRef} className="composer-model-policy" data-display="groups" data-level="list" onKeyDown={moveFocus}>
      <PolicyHeading title={translate('chat.policyGroups')} queueing={queueing} liveModelSwitch={liveModelSwitch} saving={saving} action={resetAll} />
      <PolicyNotices policy={policy} />
      {searchable ? (
        <div className="composer-policy-search">
          <label>
            <Search size={13} aria-hidden="true" />
            <input type="search" value={query} placeholder={translate('chat.policySearch')} aria-label={translate('chat.policySearch')}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && visible[0]) { event.preventDefault(); setOpenGroupId(visible[0].id); }
              }} />
          </label>

        </div>
      ) : null}
      {searchable && needle ? (
        <p className="composer-policy-section" role="status">{translate('chat.policySearchCount', { value1: visible.length, value2: groups.length })}</p>
      ) : null}
      <div className="composer-policy-groups">
        {visible.map((group) => (
          <GroupRow key={group.id} group={group} isEntry={group.id === entryGroupId} onOpen={() => setOpenGroupId(group.id)} />
        ))}
        {searchable && visible.length === 0 ? (
          <p className="composer-policy-notice">
            {translate('chat.policyNoMatch', { value1: query.trim() })}{' '}
            <button type="button" className="composer-policy-link" onClick={() => { setQuery(''); }}>
              {translate('chat.policyClearSearch')}
            </button>
          </p>
        ) : null}
      </div>

    </div>
  );
}
