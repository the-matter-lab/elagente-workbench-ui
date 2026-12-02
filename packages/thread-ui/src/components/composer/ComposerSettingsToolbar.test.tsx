/**
 * @vitest-environment jsdom
 */
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ModelOptionDto,
  ReasoningEffortDto,
  SandboxModeDto,
  ThreadContextUsageDto,
  UpdateThreadSettingsInput,
} from '@remote-codex/shared';

import type { SettingsMenu } from './types';
import { ComposerSettingsToolbar } from './ComposerSettingsToolbar';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const modelOptions: ModelOptionDto[] = [
  {
    id: 'gpt-5',
    model: 'gpt-5',
    displayName: 'GPT-5',
    description: '',
    isDefault: true,
    hidden: false,
    supportedReasoningEfforts: [
      { reasoningEffort: 'low', description: '' },
      { reasoningEffort: 'medium', description: '' },
    ],
    defaultReasoningEffort: 'medium',
  },
  {
    id: 'gpt-5-mini',
    model: 'gpt-5-mini',
    displayName: 'GPT-5 mini',
    description: '',
    isDefault: false,
    hidden: false,
    supportedReasoningEfforts: [
      { reasoningEffort: 'minimal', description: '' },
    ],
    defaultReasoningEffort: 'minimal',
  },
];

function renderNode(node: ReactNode) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(node);
  });

  return container;
}

function renderToolbar({
  initialOpenMenu = null,
  reasoningEffort = 'medium',
  disabled = false,
  goalBusy = false,
  activeView = 'chat',
  sandboxMode = 'workspace-write',
  sandboxModeAvailable = true,
  supportedEfforts = modelOptions[0]?.supportedReasoningEfforts ?? [],
  effortControlsDisabled = false,
  effortControlTitle = 'Select reasoning effort',
  onUpdateSettings = vi.fn(),
  model = 'gpt-5',
  availableModels = modelOptions,
  agent,
  queueing = false,
  liveModelSwitch = false,
  promptEmpty = false,
  contextUsage = null,
}: {
  initialOpenMenu?: SettingsMenu;
  reasoningEffort?: ReasoningEffortDto | null;
  disabled?: boolean;
  goalBusy?: boolean;
  activeView?: 'chat' | 'shell';
  sandboxMode?: SandboxModeDto | null;
  sandboxModeAvailable?: boolean;
  supportedEfforts?: ModelOptionDto['supportedReasoningEfforts'];
  effortControlsDisabled?: boolean;
  effortControlTitle?: string;
  onUpdateSettings?: (input: UpdateThreadSettingsInput) => void;
  model?: string;
  availableModels?: ModelOptionDto[];
  agent?: string;
  queueing?: boolean;
  liveModelSwitch?: boolean;
  promptEmpty?: boolean;
  contextUsage?: ThreadContextUsageDto | null;
} = {}) {
  function Harness() {
    const [openMenu, setOpenMenu] = useState<SettingsMenu>(initialOpenMenu);

    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <ComposerSettingsToolbar
          openMenu={openMenu}
          model={model}
          agent={agent}
          queueing={queueing}
          liveModelSwitch={liveModelSwitch}
          modelOptions={availableModels}
          modelContextTitle="1k / 8k tokens"
          contextUsage={contextUsage}
          reasoningEffort={reasoningEffort}
          supportedEfforts={supportedEfforts}
          sandboxMode={sandboxMode}
          sandboxModeAvailable={sandboxModeAvailable}
          settingsBusy={false}
          goalComposeMode={false}
          goalBusy={goalBusy}
          activeView={activeView}
          disabled={disabled}
          promptEmpty={promptEmpty}
          fastMode={false}
          sendButtonLabel="Send"
          sendButtonClassName="send-state"
          modelControlsDisabled={false}
          effortControlsDisabled={effortControlsDisabled}
          effortControlTitle={effortControlTitle}
          inlineToggleClassName="inline-toggle"
          menuItemClassName="menu-item"
          sendButtonBaseClassName="send-base"
          onSetOpenMenu={setOpenMenu}
          onUpdateSettings={onUpdateSettings}
        />
      </form>
    );
  }

  return renderNode(<Harness />);
}

function buttonByText(view: HTMLElement, text: string) {
  return Array.from(view.querySelectorAll<HTMLButtonElement>('button')).find(
    (button) => button.textContent?.includes(text),
  );
}

describe('ComposerSettingsToolbar', () => {
  it.each([
    [{ availability: 'available', tokensInContextWindow: 64400, modelContextWindow: 200000 }, '64.4K / 200K'],
    [{ availability: 'available', tokensInContextWindow: 0, modelContextWindow: 128000 }, '0K / 128K'],
  ] as const)('shows actual context use and capacity in the model menu (%j)', (usage, expected) => {
    const element = renderToolbar({ initialOpenMenu: 'model', contextUsage: usage as ThreadContextUsageDto | null });
    expect(document.querySelector('.composer-context-value')?.textContent).toBe(expected);
    expect(document.querySelector('.composer-context-summary')?.textContent).toContain('Context');
    act(() => element.querySelector<HTMLButtonElement>('[data-testid="composer-model-label"]')!.click());
    expect(document.querySelector('.composer-context-summary')).toBeNull();
  });

  it.each([null, { availability: 'unavailable' }, { availability: 'available' }])('omits the context row and its title text without a usable reading (ElAgente, %j)', (usage) => {
    renderToolbar({ initialOpenMenu: 'model', contextUsage: usage as ThreadContextUsageDto | null });
    expect(document.querySelector('[data-testid="composer-model-label"]')?.getAttribute('title')).not.toMatch(/context/i);
    expect(document.querySelector('.composer-model-menu')).not.toBeNull();
    expect(document.querySelector('.composer-context-summary')).toBeNull();
  });

  it.each([
    [true, 'Applies from the next model call'],
    [false, 'Applies from the next turn'],
  ])('says when a model chosen during a turn takes effect (live switch: %s)', (liveModelSwitch, note) => {
    renderToolbar({ initialOpenMenu: 'model', queueing: true, liveModelSwitch });
    expect(document.querySelector('.composer-model-menu-note')?.textContent).toBe(note);
  });

  it('says nothing about timing while no turn runs', () => {
    renderToolbar({ initialOpenMenu: 'model', liveModelSwitch: true });
    expect(document.querySelector('.composer-model-menu-note')).toBeNull();
  });

  it('keeps the send icon and button type consistent across themes and idle states', () => {
    const classic = renderToolbar({ agent: 'claude', promptEmpty: true });
    const empty = classic.querySelector<HTMLButtonElement>('.thread-composer-primary-action')!;
    expect(empty.querySelector('path')?.getAttribute('d')).toBe('M12 19V5');
    expect(empty.getAttribute('aria-label')).toBe('Send message');
    expect(empty.type).toBe('button');
    expect(empty.disabled).toBe(true);
    expect(classic.querySelector('.composer-model-avatar')).toBeNull();
    act(() => root?.unmount());
    container?.remove();

    document.documentElement.dataset.themeFeatures = 'composer.modelAvatar composer.intentIcons';
    const plum = renderToolbar({ agent: 'claude' });
    expect(plum.querySelector('.composer-model-avatar')?.getAttribute('data-agent')).toBe('claude');
    const ready = plum.querySelector<HTMLButtonElement>('.thread-composer-primary-action')!;
    expect(ready.querySelector('[data-icon="send-up"]')).not.toBeNull();
    expect(ready.title).toBe('Send message');
    expect(ready.disabled).toBe(false);
  });

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    (
      globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    delete document.documentElement.dataset.themeFeatures;
    if (root) act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
    vi.unstubAllGlobals();
  });

  it('preserves the full model name in a clickable label with effort and context in its title', () => {
    const view = renderToolbar({
      contextUsage: { availability: 'available', tokensInContextWindow: 1000, modelContextWindow: 8000 } as ThreadContextUsageDto,
      model: 'opus[1m]',
      availableModels: [
        {
          ...modelOptions[0]!,
          model: 'opus[1m]',
          displayName: 'Opus · 5 (1M context)',
        },
      ],
    });
    const label = view.querySelector('[data-testid="composer-model-label"]');
    expect(label?.querySelector('.composer-model-name')?.textContent).toBe(
      'Opus · 5 (1M context)',
    );
    expect(label?.querySelector('.composer-model-effort')?.textContent).toBe(
      'medium',
    );
    expect(label?.getAttribute('title')).toContain('medium');
    expect(label?.getAttribute('title')).toContain('1k / 8k tokens');
    expect(label?.closest('button')?.getAttribute('type')).toBe('button');
    expect(label?.getAttribute('tabindex')).toBeNull();
  });

  it('selects models and effort without restoring the separate permission control', () => {
    const onUpdateSettings = vi.fn();
    const view = renderToolbar({ initialOpenMenu: 'model', onUpdateSettings });
    expect(view.querySelector('[data-composer-menu-trigger]')).not.toBeNull();
    expect(view.querySelector('[data-composer-menu-surface]')).not.toBeNull();
    expect(view.querySelector('.composer-sandbox-control')).toBeNull();
    act(() => buttonByText(view, 'GPT-5 mini')!.click());
    expect(onUpdateSettings).toHaveBeenCalledWith({
      model: 'gpt-5-mini',
      reasoningEffort: 'minimal',
    });
    // The level names belong to the slider, which steps a level at a time from the keyboard.
    const thumb = view.querySelector<HTMLElement>('.composer-reasoning-thumb')!;
    act(() => { thumb.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    expect(onUpdateSettings).toHaveBeenCalledWith({ reasoningEffort: 'low' });
    expect(buttonByText(view, 'Plan')).toBeUndefined();
  });

  it('keeps the chat send button disabled when composer input is disabled', () => {
    const view = renderToolbar({ disabled: true });

    expect(
      view.querySelector<HTMLButtonElement>('[aria-label="Send message"]')
        ?.disabled,
    ).toBe(true);
  });

  it('does not disable the shell send button from chat prompt disabled state', () => {
    const view = renderToolbar({ activeView: 'shell', disabled: true });

    expect(
      view.querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.disabled,
    ).toBe(false);
  });
});
