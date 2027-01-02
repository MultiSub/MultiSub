import { MESSAGE_SOURCE, type ContentToPageMessage, type PageToContentMessage, type SubtitleCue, type SubtitleTrack } from './messages';
import { findMarkedSubtitlesGroups, readNativeSubtitleOptions } from './native-menu';
import {
  pictureBox,
  separatePosition,
  subtitleFontSizePx,
  subtitlePlacement,
  type PlayerGeometry,
  type SubtitlePlacement,
} from './picture-layout';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  SETTINGS_STORAGE_KEY,
  renderedPrimaryTextScale,
  sanitizeSubtitleSettings,
  subtitleFontFamilyCss,
  type SubtitleSettings,
} from './settings';
import {
  didSubtitleTrackChange,
  shouldPreserveLowerSubtitleSlot,
  shouldUsePluginPrimary,
} from './subtitle-state';
import { createTimelineOffsetTracker } from './timeline';
import { trackForNativeSubtitleOption, tracksWithNativeLabels } from './track-matching';

interface StoredSelection {
  secondaryTrackId?: string | null;
  secondaryLanguage?: string | null;
}

interface ActiveMenuIntegration {
  menu: HTMLElement;
  subtitlesGroup: HTMLElement;
  subtitlesColumn: HTMLElement;
  menuLayout: HTMLElement;
  mode: 'columns' | 'fallback';
  nativeColumns: HTMLElement[];
}

const STORAGE_KEYS: (keyof StoredSelection)[] = ['secondaryTrackId', 'secondaryLanguage'];
const DEBUG_SNAPSHOT_ID = 'hbo-dual-sub-debug';
const DEBUG_SNAPSHOT_INTERVAL_MS = 250;
const PLAYER_GEOMETRY_INTERVAL_MS = 100;
const SUBTITLE_TIME_JUMP_RESET_SECONDS = 1;

let timelineOffsetFor = createTimelineOffsetTracker();

let tracks: SubtitleTrack[] = [];
let manifestDuration: number | undefined;
let selectedTrackId: string | null = null;
let cues: SubtitleCue[] = [];
let primaryTrackId: string | null = null;
let primaryCues: SubtitleCue[] = [];
let overlay: HTMLDivElement | undefined;
let primaryOverlay: HTMLDivElement | undefined;
let bottomStack: HTMLDivElement | undefined;
let storedSelectionPromise: Promise<StoredSelection> | undefined;
let storedSettingsPromise: Promise<SubtitleSettings> | undefined;
let subtitleSettings: SubtitleSettings = DEFAULT_SUBTITLE_SETTINGS;
let animationStarted = false;
let currentCueText = '';
let currentPrimaryCueText = '';
let heldSecondaryOverlayHeight = 0;
let heldSecondaryOverlayForPrimaryText: string | null = null;
let playerGeometry: PlayerGeometry | undefined;
let lastGeometryCheckAt = 0;
let trackedSubtitleVideo: HTMLVideoElement | undefined;
let lastSubtitleVideoTime: number | undefined;
let menuRenderQueued = false;
let activeMenuIntegration: ActiveMenuIntegration | undefined;
let debugSnapshotElement: HTMLScriptElement | undefined;
let lastDebugSnapshotAt = 0;

injectPageHook();
void loadStoredSettings();
loadStoredSelection();
installMessageListener();
installStorageListener();
onDocumentReady(() => {
  ensureOverlay();
  ensurePrimaryOverlay();
  installFullscreenObserver();
  installMenuObserver();
  startSubtitleLoop();
});

function injectPageHook(): void {
  const script = document.createElement('script');
  script.src = `${chrome.runtime.getURL('page-hook.js')}?v=${Date.now().toString(36)}`;
  script.async = false;
  script.onload = () => script.remove();
  (document.documentElement || document.head).append(script);
}

function loadStoredSelection(): Promise<StoredSelection> {
  storedSelectionPromise ??= new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEYS, (items) => resolve(items as StoredSelection));
  });
  return storedSelectionPromise;
}

function loadStoredSettings(): Promise<SubtitleSettings> {
  storedSettingsPromise ??= new Promise((resolve) => {
    chrome.storage.local.get([SETTINGS_STORAGE_KEY], (items) => {
      const settings = sanitizeSubtitleSettings((items as Record<string, unknown>)[SETTINGS_STORAGE_KEY]);
      subtitleSettings = settings;
      applyOverlaySettings();
      updatePrimaryModeState();
      resolve(settings);
    });
  });
  return storedSettingsPromise;
}

function installStorageListener(): void {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || changes[SETTINGS_STORAGE_KEY] === undefined) {
      return;
    }

    subtitleSettings = sanitizeSubtitleSettings(changes[SETTINGS_STORAGE_KEY].newValue);
    storedSettingsPromise = Promise.resolve(subtitleSettings);
    applyOverlaySettings();
    updatePrimaryModeState();
  });
}

function installMessageListener(): void {
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window || !isPageToContentMessage(event.data)) {
      return;
    }

    switch (event.data.type) {
      case 'tracks':
        if (
          primaryTrackId !== null &&
          didSubtitleTrackChange(
            tracks.find((track) => track.id === primaryTrackId),
            event.data.tracks.find((track) => track.id === primaryTrackId),
          )
        ) {
          primaryCues = [];
          updateNativeCaptionVisibility();
          applyOverlaySettings();
          clearPrimaryOverlay();
        }
        if (
          selectedTrackId !== null &&
          didSubtitleTrackChange(
            tracks.find((track) => track.id === selectedTrackId),
            event.data.tracks.find((track) => track.id === selectedTrackId),
          )
        ) {
          cues = [];
          clearOverlay();
        }
        tracks = event.data.tracks;
        manifestDuration = event.data.manifestDuration;
        syncPrimaryTrackFromNative();
        if (selectedTrackId !== null && !tracks.some((track) => track.id === selectedTrackId)) {
          selectSecondaryTrack(null, { persist: false });
        }
        void restoreSelectionFromStorage();
        queueMenuRender();
        publishDebugSnapshot();
        break;
      case 'cues':
        if (cues.length === 0 && primaryCues.length === 0) {
          // Measure again for a title's first subtitles, because the player may have corrected its duration.
          timelineOffsetFor = createTimelineOffsetTracker();
        }
        if (event.data.slot === 'primary' && event.data.trackId === primaryTrackId) {
          primaryCues = event.data.cues;
          updateNativeCaptionVisibility();
          applyOverlaySettings();
          clearPrimaryOverlay();
          syncSubtitleToVideo();
          publishDebugSnapshot();
        } else if ((event.data.slot ?? 'secondary') === 'secondary' && event.data.trackId === selectedTrackId) {
          cues = event.data.cues;
          clearOverlay();
          syncSubtitleToVideo();
          publishDebugSnapshot();
        }
        break;
      case 'error':
        console.warn(`[HBO Dual Sub] ${event.data.message}`);
        break;
    }
  });
}

/** Runs for every title, because one without the preferred language leaves nothing selected. */
async function restoreSelectionFromStorage(): Promise<void> {
  if (selectedTrackId !== null || tracks.length === 0) {
    return;
  }

  const storedSelection = await loadStoredSelection();
  await loadStoredSettings();
  if (selectedTrackId !== null || storedSelection.secondaryTrackId == null) {
    return;
  }

  const matchingTrack =
    tracks.find((track) => track.id === storedSelection.secondaryTrackId) ??
    tracks.find((track) => track.language === storedSelection.secondaryLanguage);

  if (matchingTrack !== undefined) {
    selectSecondaryTrack(matchingTrack.id, { persist: false });
  }
}

function installMenuObserver(): void {
  const observer = new MutationObserver((mutations) => {
    const onlyPluginMenuChanged = mutations.every((mutation) => {
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      return target?.closest('[data-hbo-dual-sub-menu]') !== null;
    });

    if (!onlyPluginMenuChanged) {
      queueMenuRender();
    }
  });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['aria-checked', 'aria-label'],
    childList: true,
    subtree: true,
  });
  queueMenuRender();
}

function installFullscreenObserver(): void {
  document.addEventListener('fullscreenchange', syncOverlayHost);
  document.addEventListener('webkitfullscreenchange', syncOverlayHost);
  syncOverlayHost();
}

function queueMenuRender(): void {
  if (menuRenderQueued) {
    return;
  }

  menuRenderQueued = true;
  window.setTimeout(() => {
    menuRenderQueued = false;
    renderMenuIfPresent();
  }, 50);
}

function renderMenuIfPresent(): void {
  const subtitlesGroup = findNativeSubtitlesGroup();
  if (subtitlesGroup === undefined) {
    cleanupMenuIntegration();
    return;
  }

  const subtitlesColumn = subtitlesGroup.parentElement;
  if (subtitlesColumn === null) {
    cleanupMenuIntegration();
    return;
  }

  const menuLayout = subtitlesColumn.parentElement;
  if (menuLayout === null) {
    cleanupMenuIntegration();
    return;
  }

  const nativeColumns = findReliableNativeMenuColumns(menuLayout, subtitlesColumn, subtitlesGroup);
  const mode: ActiveMenuIntegration['mode'] = nativeColumns === undefined ? 'fallback' : 'columns';

  if (!matchesActiveMenuIntegration(subtitlesGroup, subtitlesColumn, menuLayout, mode, nativeColumns ?? [])) {
    cleanupMenuIntegration();
    const menu = createSecondaryMenuElement();
    syncNativeMenuTypography(menu, subtitlesGroup);

    if (nativeColumns === undefined) {
      configureFallbackMenu(menu, subtitlesColumn, subtitlesGroup);
    } else {
      syncNativeColumnMetrics(menu, subtitlesGroup, menuLayout, nativeColumns);
      configureThreeColumnMenu(menu, menuLayout, nativeColumns);
    }

    activeMenuIntegration = {
      menu,
      subtitlesGroup,
      subtitlesColumn,
      menuLayout,
      mode,
      nativeColumns: nativeColumns ?? [],
    };
  }

  syncPrimaryTrackFromNative();
  const menu = activeMenuIntegration?.menu;
  if (menu !== undefined) {
    renderSecondaryMenu(menu, subtitlesGroup);
  }
}

function createSecondaryMenuElement(): HTMLElement {
  const menu = document.createElement('section');
  menu.dataset.hboDualSubMenu = 'true';
  menu.className = 'hbo-dual-sub-menu';
  return menu;
}

function findReliableNativeMenuColumns(
  menuLayout: HTMLElement,
  subtitlesColumn: HTMLElement,
  subtitlesGroup: HTMLElement,
): HTMLElement[] | undefined {
  const directChildren = Array.from(menuLayout.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement && child.closest('[data-hbo-dual-sub-menu]') === null,
  );
  const nativeColumns = directChildren.filter((column) => hasNativeRadioGroup(column));

  if (
    directChildren.length !== 2 ||
    nativeColumns.length !== 2 ||
    !nativeColumns.includes(subtitlesColumn) ||
    !subtitlesColumn.contains(subtitlesGroup)
  ) {
    return undefined;
  }

  return nativeColumns;
}

function hasNativeRadioGroup(column: HTMLElement): boolean {
  return Array.from(column.querySelectorAll<HTMLElement>('[role="radiogroup"]')).some(
    (group) => group.closest('[data-hbo-dual-sub-menu]') === null,
  );
}

function matchesActiveMenuIntegration(
  subtitlesGroup: HTMLElement,
  subtitlesColumn: HTMLElement,
  menuLayout: HTMLElement,
  mode: ActiveMenuIntegration['mode'],
  nativeColumns: HTMLElement[],
): boolean {
  const active = activeMenuIntegration;
  if (
    active === undefined ||
    !active.menu.isConnected ||
    active.subtitlesGroup !== subtitlesGroup ||
    active.subtitlesColumn !== subtitlesColumn ||
    active.menuLayout !== menuLayout ||
    active.mode !== mode ||
    active.nativeColumns.length !== nativeColumns.length
  ) {
    return false;
  }

  return active.nativeColumns.every((column, index) => column === nativeColumns[index] && column.isConnected);
}

function configureFallbackMenu(menu: HTMLElement, subtitlesColumn: HTMLElement, subtitlesGroup: HTMLElement): void {
  subtitlesColumn.classList.add('hbo-dual-sub-menu-column');
  subtitlesGroup.classList.add('hbo-dual-sub-menu__primary-list');
  subtitlesGroup.insertAdjacentElement('afterend', menu);
}

function configureThreeColumnMenu(
  menu: HTMLElement,
  menuLayout: HTMLElement,
  nativeColumns: HTMLElement[],
): void {
  menuLayout.classList.add('hbo-dual-sub-menu-layout');
  for (const column of nativeColumns) {
    column.classList.add('hbo-dual-sub-native-column');
  }
  nativeColumns[nativeColumns.length - 1]?.insertAdjacentElement('afterend', menu);
}

function cleanupMenuIntegration(): void {
  const active = activeMenuIntegration;
  activeMenuIntegration = undefined;

  if (active !== undefined) {
    clearMenuStyleProperties(active.menu);
    active.menu.remove();
    clearMenuLayoutProperties(active.menuLayout);
    active.subtitlesColumn.classList.remove('hbo-dual-sub-menu-column', 'hbo-dual-sub-native-column');
    active.subtitlesGroup.classList.remove('hbo-dual-sub-menu__primary-list');
    for (const column of active.nativeColumns) {
      column.classList.remove('hbo-dual-sub-native-column');
    }
  }

  for (const menu of document.querySelectorAll<HTMLElement>('[data-hbo-dual-sub-menu]')) {
    clearMenuStyleProperties(menu);
    menu.remove();
  }
  for (const layout of document.querySelectorAll<HTMLElement>('.hbo-dual-sub-menu-layout')) {
    clearMenuLayoutProperties(layout);
  }
  for (const column of document.querySelectorAll<HTMLElement>('.hbo-dual-sub-native-column')) {
    column.classList.remove('hbo-dual-sub-native-column');
  }
  for (const column of document.querySelectorAll<HTMLElement>('.hbo-dual-sub-menu-column')) {
    column.classList.remove('hbo-dual-sub-menu-column');
  }
  for (const list of document.querySelectorAll<HTMLElement>('.hbo-dual-sub-menu__primary-list')) {
    list.classList.remove('hbo-dual-sub-menu__primary-list');
  }
}

function clearMenuLayoutProperties(layout: HTMLElement): void {
  layout.classList.remove('hbo-dual-sub-menu-layout');
  layout.style.removeProperty('--hbo-dual-sub-native-column-width');
  layout.style.removeProperty('--hbo-dual-sub-native-column-height');
  layout.style.removeProperty('--hbo-dual-sub-measured-column-gap');
}

function clearMenuStyleProperties(menu: HTMLElement): void {
  for (const property of [
    '--hbo-dual-sub-option-font-size',
    '--hbo-dual-sub-option-line-height',
    '--hbo-dual-sub-option-font-weight',
    '--hbo-dual-sub-option-letter-spacing',
    '--hbo-dual-sub-option-height',
    '--hbo-dual-sub-heading-font-size',
    '--hbo-dual-sub-heading-line-height',
    '--hbo-dual-sub-heading-font-weight',
    '--hbo-dual-sub-heading-padding-bottom',
    '--hbo-dual-sub-heading-list-gap',
    '--hbo-dual-sub-heading-divider-width',
    '--hbo-dual-sub-heading-divider-style',
    '--hbo-dual-sub-heading-divider-color',
    '--hbo-dual-sub-column-padding-top',
    '--hbo-dual-sub-column-padding-right',
    '--hbo-dual-sub-column-padding-bottom',
    '--hbo-dual-sub-column-padding-left',
  ]) {
    menu.style.removeProperty(property);
  }
}

function syncNativeMenuTypography(menu: HTMLElement, subtitlesGroup: HTMLElement): void {
  const nativeOption = subtitlesGroup.querySelector<HTMLElement>('[role="radio"]');
  if (nativeOption !== null) {
    const optionStyle = window.getComputedStyle(nativeOption);
    const optionHeight = nativeOption.getBoundingClientRect().height;
    menu.style.setProperty('--hbo-dual-sub-option-font-size', optionStyle.fontSize);
    menu.style.setProperty('--hbo-dual-sub-option-line-height', optionStyle.lineHeight);
    menu.style.setProperty('--hbo-dual-sub-option-font-weight', optionStyle.fontWeight);
    menu.style.setProperty('--hbo-dual-sub-option-letter-spacing', optionStyle.letterSpacing);
    if (optionHeight > 0) {
      menu.style.setProperty('--hbo-dual-sub-option-height', `${optionHeight.toFixed(2)}px`);
    }
  }

  const nativeHeading = subtitlesGroup.previousElementSibling;
  if (nativeHeading instanceof HTMLElement) {
    const headingStyle = window.getComputedStyle(nativeHeading);
    menu.style.setProperty('--hbo-dual-sub-heading-font-size', headingStyle.fontSize);
    menu.style.setProperty('--hbo-dual-sub-heading-line-height', headingStyle.lineHeight);
    menu.style.setProperty('--hbo-dual-sub-heading-font-weight', headingStyle.fontWeight);
    menu.style.setProperty('--hbo-dual-sub-heading-padding-bottom', headingStyle.paddingBottom);

    const headingRect = nativeHeading.getBoundingClientRect();
    const listGap = subtitlesGroup.getBoundingClientRect().top - headingRect.bottom;
    if (Number.isFinite(listGap) && listGap >= 0) {
      menu.style.setProperty('--hbo-dual-sub-heading-list-gap', `${listGap.toFixed(2)}px`);
    }

    const dividerWidth = Number.parseFloat(headingStyle.borderBottomWidth);
    if (dividerWidth > 0 && headingStyle.borderBottomStyle !== 'none') {
      menu.style.setProperty('--hbo-dual-sub-heading-divider-width', headingStyle.borderBottomWidth);
      menu.style.setProperty('--hbo-dual-sub-heading-divider-style', headingStyle.borderBottomStyle);
      menu.style.setProperty('--hbo-dual-sub-heading-divider-color', headingStyle.borderBottomColor);
    }
  }
}

function syncNativeColumnMetrics(
  menu: HTMLElement,
  subtitlesGroup: HTMLElement,
  menuLayout: HTMLElement,
  nativeColumns: HTMLElement[],
): void {
  const subtitlesColumn = subtitlesGroup.parentElement;
  if (subtitlesColumn !== null) {
    const columnStyle = window.getComputedStyle(subtitlesColumn);
    menu.style.setProperty('--hbo-dual-sub-column-padding-top', columnStyle.paddingTop);
    menu.style.setProperty('--hbo-dual-sub-column-padding-right', columnStyle.paddingRight);
    menu.style.setProperty('--hbo-dual-sub-column-padding-bottom', columnStyle.paddingBottom);
    menu.style.setProperty('--hbo-dual-sub-column-padding-left', columnStyle.paddingLeft);

    const columnWidth = subtitlesColumn.getBoundingClientRect().width;
    if (columnWidth > 0) {
      menuLayout.style.setProperty('--hbo-dual-sub-native-column-width', `${columnWidth.toFixed(2)}px`);
    }
  }

  const nativeColumnHeight = Math.max(...nativeColumns.map((column) => column.getBoundingClientRect().height), 0);
  if (nativeColumnHeight > 0) {
    menuLayout.style.setProperty('--hbo-dual-sub-native-column-height', `${nativeColumnHeight.toFixed(2)}px`);
  }

  const layoutStyle = window.getComputedStyle(menuLayout);
  const nativeGap = Number.parseFloat(layoutStyle.columnGap);
  if (Number.isFinite(nativeGap) && nativeGap >= 0) {
    menuLayout.style.setProperty('--hbo-dual-sub-measured-column-gap', `${nativeGap.toFixed(2)}px`);
  }
}

function renderSecondaryMenu(menu: HTMLElement, subtitlesGroup: HTMLElement): void {
  const nativeOptions = readNativeSubtitleOptions(subtitlesGroup).filter((option) => !option.isOff);
  const displayTracks = tracksWithNativeLabels(tracks, nativeOptions);
  const renderKey = JSON.stringify({
    tracks: displayTracks.map((track) => [track.id, track.displayLabel]),
  });
  if (menu.dataset.hboDualSubRenderKey === renderKey) {
    for (const option of menu.querySelectorAll<HTMLElement>('[role="radio"]')) {
      const trackId = option.dataset.hboDualSubTrackId;
      const checked = trackId === undefined ? selectedTrackId === null : trackId === selectedTrackId;
      option.setAttribute('aria-checked', String(checked));
    }
    return;
  }

  const heading = document.createElement('span');
  heading.className = 'hbo-dual-sub-menu__heading';
  heading.setAttribute('role', 'heading');
  heading.textContent = 'Secondary Subtitles';

  const list = document.createElement('div');
  list.className = 'hbo-dual-sub-menu__list';
  list.setAttribute('role', 'radiogroup');
  list.setAttribute('aria-label', 'Secondary Subtitles');

  list.append(createOptionButton('Off', selectedTrackId === null, () => selectSecondaryTrack(null)));

  for (const track of displayTracks) {
    const option = createOptionButton(track.displayLabel, selectedTrackId === track.id, () => selectSecondaryTrack(track.id));
    option.dataset.hboDualSubTrackId = track.id;
    option.dataset.hboDualSubLanguage = track.language;
    list.append(option);
  }

  menu.replaceChildren(heading, list);
  menu.dataset.hboDualSubRenderKey = renderKey;
}

function createOptionButton(label: string, checked: boolean, onSelect: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hbo-dual-sub-menu__option';
  button.setAttribute('role', 'radio');
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-checked', String(checked));
  button.textContent = label;
  let selectedFromPointer = false;

  const stopNativeMenuHandling = (event: Event): void => {
    event.stopPropagation();
  };

  const selectFromPointer = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return;
    }

    selectedFromPointer = true;
    event.preventDefault();
    event.stopPropagation();
    onSelect();
  };

  button.addEventListener('pointerdown', selectFromPointer, { capture: true });
  button.addEventListener('pointerup', stopNativeMenuHandling, { capture: true });
  button.addEventListener('mousedown', stopNativeMenuHandling);
  button.addEventListener('mouseup', stopNativeMenuHandling);
  button.addEventListener('touchstart', stopNativeMenuHandling, { passive: true });
  button.addEventListener('touchend', stopNativeMenuHandling);
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (selectedFromPointer) {
      selectedFromPointer = false;
      return;
    }
    onSelect();
  });
  button.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    onSelect();
  });

  return button;
}

function selectSecondaryTrack(trackId: string | null, options: { persist?: boolean } = {}): void {
  selectedTrackId = trackId;
  cues = [];
  clearOverlay();
  applyOverlayStyles();
  sendToPage({ source: MESSAGE_SOURCE, direction: 'content-to-page', type: 'select', slot: 'secondary', trackId });
  queueMenuRender();

  if (options.persist !== false) {
    const track = tracks.find((candidate) => candidate.id === trackId);
    persistSelection({
      secondaryTrackId: track?.id ?? null,
      secondaryLanguage: track?.language ?? null,
    });
  }
}

function syncPrimaryTrackFromNative(): void {
  if (!primaryPluginModeEnabled()) {
    selectPrimaryTrack(null);
    return;
  }

  const subtitlesGroup = findNativeSubtitlesGroup();
  if (subtitlesGroup === undefined) {
    updateNativeCaptionVisibility();
    return;
  }

  const nativeOptions = readNativeSubtitleOptions(subtitlesGroup).filter((option) => !option.isOff);
  const selected = nativeOptions.find((option) => option.checked);
  const track = selected === undefined ? undefined : trackForNativeSubtitleOption(tracks, selected, nativeOptions);
  selectPrimaryTrack(track?.id ?? null);
}

function selectPrimaryTrack(trackId: string | null): void {
  if (primaryTrackId === trackId) {
    updateNativeCaptionVisibility();
    return;
  }

  primaryTrackId = trackId;
  primaryCues = [];
  clearPrimaryOverlay();
  updateNativeCaptionVisibility();
  applyOverlayStyles();
  sendToPage({ source: MESSAGE_SOURCE, direction: 'content-to-page', type: 'select', slot: 'primary', trackId });
}

function updatePrimaryModeState(): void {
  if (primaryPluginModeEnabled()) {
    syncPrimaryTrackFromNative();
  } else {
    selectPrimaryTrack(null);
  }
  updateNativeCaptionVisibility();
}

function primaryPluginModeEnabled(): boolean {
  return subtitleSettings.primarySubtitleMode === 'plugin';
}

function updateNativeCaptionVisibility(): void {
  document.documentElement.dataset.hboDualSubPrimaryMode =
    shouldUsePluginPrimary(subtitleSettings.primarySubtitleMode, primaryTrackId, primaryCues) ? 'plugin' : 'native';
}

function persistSelection(selection: StoredSelection): void {
  storedSelectionPromise = Promise.resolve(selection);
  try {
    void chrome.storage.local.set(selection);
  } catch (error) {
    console.warn(`[HBO Dual Sub] Unable to persist selection: ${messageFromError(error)}`);
  }
}

function startSubtitleLoop(): void {
  if (animationStarted) {
    return;
  }

  animationStarted = true;

  const tick = () => {
    syncPlayerGeometryThrottled();
    syncSubtitleToVideo();
    window.requestAnimationFrame(tick);
  };

  window.requestAnimationFrame(tick);
}

function syncSubtitleToVideo(): void {
  const video = document.querySelector('video');
  if (video === null) {
    resetSubtitlePlaybackTracking();
    updateOverlay('');
    updatePrimaryOverlay('');
    publishDebugSnapshotThrottled();
    return;
  }

  const currentTime = video.currentTime;
  const resetLayout = updateSubtitlePlaybackTracking(video, currentTime);
  const cueTime = currentTime - timelineOffset(video);
  const activeSecondaryCues = selectedTrackId === null || cues.length === 0 ? [] : findCuesAt(cueTime, cues);
  const activePrimaryCues = primaryTrackId === null || primaryCues.length === 0 ? [] : findCuesAt(cueTime, primaryCues);
  const secondaryText = activeSubtitleText(activeSecondaryCues);
  const primaryText = activeSubtitleText(activePrimaryCues);
  const preserveLowerSlot = shouldPreserveLowerSubtitleSlot({
    activeUpperCues: activePrimaryCues,
    currentTime: cueTime,
    heldForUpperText: heldSecondaryOverlayForPrimaryText,
    lowerSlotOccupied: currentCueText.trim() !== '' || heldSecondaryOverlayHeight > 0,
    lowerText: secondaryText,
    previousUpperText: currentPrimaryCueText,
    reset: resetLayout,
    stacked: shouldStackLowerSubtitles(),
    upperText: primaryText,
  });

  updateOverlay(secondaryText, { preserveLowerSlot, upperText: primaryText });
  updatePrimaryOverlay(primaryText);
  publishDebugSnapshotThrottled();
}

/** How far the video's timeline is ahead of the manifest's, which the cue times follow. */
function timelineOffset(video: HTMLVideoElement): number {
  return timelineOffsetFor(
    { element: video, source: video.currentSrc, duration: video.duration },
    manifestDuration,
  );
}

function updateSubtitlePlaybackTracking(video: HTMLVideoElement, currentTime: number): boolean {
  const resetLayout =
    trackedSubtitleVideo !== video ||
    video.seeking ||
    (lastSubtitleVideoTime !== undefined &&
      Math.abs(currentTime - lastSubtitleVideoTime) > SUBTITLE_TIME_JUMP_RESET_SECONDS);
  trackedSubtitleVideo = video;
  lastSubtitleVideoTime = currentTime;
  return resetLayout;
}

function resetSubtitlePlaybackTracking(): void {
  trackedSubtitleVideo = undefined;
  lastSubtitleVideoTime = undefined;
  resetSecondaryLayoutPlaceholder();
}

function activeSubtitleText(activeCues: SubtitleCue[]): string {
  if (activeCues.length === 0) {
    return '';
  }

  return Array.from(new Set(activeCues.map((cue) => cue.text))).join('\n');
}

function findCuesAt(time: number, sourceCues: SubtitleCue[] = cues): SubtitleCue[] {
  const lastStartedIndex = lastStartedCueIndex(time, sourceCues);

  if (lastStartedIndex === -1) {
    return [];
  }

  const activeCues: SubtitleCue[] = [];
  for (let index = 0; index <= lastStartedIndex; index += 1) {
    const cue = sourceCues[index];
    if (time <= cue.end) {
      activeCues.push(cue);
    }
  }

  return activeCues;
}

function lastStartedCueIndex(time: number, sourceCues: SubtitleCue[] = cues): number {
  let low = 0;
  let high = sourceCues.length - 1;
  let lastStartedIndex = -1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const cue = sourceCues[mid];

    if (cue.start <= time) {
      lastStartedIndex = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return lastStartedIndex;
}

function updateOverlay(
  text: string,
  options: { preserveLowerSlot?: boolean; upperText?: string } = {},
): void {
  ensureOverlay();
  if (overlay === undefined) {
    return;
  }

  const preserveLowerSlot = options.preserveLowerSlot === true;
  if (text === currentCueText && overlay?.textContent === text) {
    syncSecondaryLayoutPlaceholder(preserveLowerSlot, options.upperText ?? '');
    return;
  }

  if (preserveLowerSlot && text.trim() === '' && currentCueText.trim() !== '') {
    // The computed height is unaffected by the player's transform, like the style it is written back to.
    const previousHeight = Number.parseFloat(getComputedStyle(overlay).height);
    if (Number.isFinite(previousHeight) && previousHeight > 0) {
      heldSecondaryOverlayHeight = previousHeight;
      heldSecondaryOverlayForPrimaryText = options.upperText ?? null;
    }
  }

  currentCueText = text;
  overlay.textContent = text;
  syncSecondaryLayoutPlaceholder(preserveLowerSlot, options.upperText ?? '');
}

function clearOverlay(): void {
  ensureOverlay();
  resetSecondaryLayoutPlaceholder();
  currentCueText = '';
  if (overlay !== undefined) {
    overlay.textContent = '';
  }
}

function updatePrimaryOverlay(text: string): void {
  ensurePrimaryOverlay();
  if (heldSecondaryOverlayForPrimaryText !== null && heldSecondaryOverlayForPrimaryText !== text) {
    resetSecondaryLayoutPlaceholder();
  }
  if (text === currentPrimaryCueText && primaryOverlay?.textContent === text) {
    return;
  }

  currentPrimaryCueText = text;
  if (primaryOverlay !== undefined) {
    primaryOverlay.textContent = text;
  }
}

function clearPrimaryOverlay(): void {
  ensurePrimaryOverlay();
  resetSecondaryLayoutPlaceholder();
  currentPrimaryCueText = '';
  if (primaryOverlay !== undefined) {
    primaryOverlay.textContent = '';
  }
}

function syncSecondaryLayoutPlaceholder(preserveLowerSlot: boolean, upperText: string): void {
  if (
    overlay === undefined ||
    !preserveLowerSlot ||
    heldSecondaryOverlayHeight <= 0 ||
    heldSecondaryOverlayForPrimaryText !== upperText
  ) {
    resetSecondaryLayoutPlaceholder();
    return;
  }

  overlay.classList.add('hbo-dual-sub-overlay--layout-placeholder');
  overlay.style.height = `${heldSecondaryOverlayHeight.toFixed(2)}px`;
}

function resetSecondaryLayoutPlaceholder(): void {
  heldSecondaryOverlayHeight = 0;
  heldSecondaryOverlayForPrimaryText = null;
  overlay?.classList.remove('hbo-dual-sub-overlay--layout-placeholder');
  overlay?.style.removeProperty('height');
}

function publishDebugSnapshotThrottled(): void {
  const now = window.performance.now();
  if (now - lastDebugSnapshotAt < DEBUG_SNAPSHOT_INTERVAL_MS) {
    return;
  }

  lastDebugSnapshotAt = now;
  publishDebugSnapshot();
}

function publishDebugSnapshot(): void {
  const debugElement = ensureDebugSnapshotElement();
  if (debugElement === undefined) {
    return;
  }

  const video = document.querySelector('video');
  const offset = video === null ? 0 : timelineOffset(video);
  const cueTime = video === null ? null : video.currentTime - offset;
  const debugCue = (cue: SubtitleCue): SubtitleCue => ({
    start: roundTime(cue.start + offset),
    end: roundTime(cue.end + offset),
    text: cue.text,
  });
  const selectedTrack = tracks.find((track) => track.id === selectedTrackId);
  const primaryTrack = tracks.find((track) => track.id === primaryTrackId);
  const activeCues = cueTime === null ? [] : findCuesAt(cueTime, cues);
  const activePrimaryCues = cueTime === null ? [] : findCuesAt(cueTime, primaryCues);

  debugElement.textContent = JSON.stringify({
    version: 1,
    href: window.location.href,
    updatedAt: new Date().toISOString(),
    video: video instanceof HTMLVideoElement
      ? {
          currentTime: roundTime(video.currentTime),
          duration: Number.isFinite(video.duration) ? roundTime(video.duration) : null,
          paused: video.paused,
          readyState: video.readyState,
        }
      : null,
    nativeSubtitleText: nativeSubtitleText(),
    primarySubtitleMode: subtitleSettings.primarySubtitleMode,
    secondarySubtitlePlacement: subtitleSettings.secondarySubtitlePlacement,
    subtitleFontFamily: subtitleSettings.subtitleFontFamily,
    primaryOverlayText: primaryOverlay?.textContent ?? '',
    primaryTrack: primaryTrack === undefined ? null : debugTrack(primaryTrack),
    primaryTrackId,
    primaryCueCount: primaryCues.length,
    activePrimaryCues: activePrimaryCues.map(debugCue),
    secondaryOverlayText: overlay?.textContent ?? '',
    selectedTrack: selectedTrack === undefined ? null : debugTrack(selectedTrack),
    selectedTrackId,
    cueCount: cues.length,
    activeCues: activeCues.map(debugCue),
    nearbyCues:
      cueTime === null ? [] : nearbyCues(cueTime).map(({ index, ...cue }) => ({ ...debugCue(cue), index })),
    tracks: tracks.map(debugTrack),
    menu: debugMenuOptions(),
    timeline: {
      manifestDuration: manifestDuration ?? null,
      videoDuration: video !== null && Number.isFinite(video.duration) ? roundTime(video.duration) : null,
      offset,
    },
  });
}

function ensureDebugSnapshotElement(): HTMLScriptElement | undefined {
  if (debugSnapshotElement !== undefined && debugSnapshotElement.isConnected) {
    return debugSnapshotElement;
  }

  const existing = document.getElementById(DEBUG_SNAPSHOT_ID);
  if (existing instanceof HTMLScriptElement) {
    debugSnapshotElement = existing;
    return debugSnapshotElement;
  }

  if (document.documentElement === null) {
    return undefined;
  }

  debugSnapshotElement = document.createElement('script');
  debugSnapshotElement.id = DEBUG_SNAPSHOT_ID;
  debugSnapshotElement.type = 'application/json';
  document.documentElement.append(debugSnapshotElement);
  return debugSnapshotElement;
}

function nearbyCues(time: number): Array<SubtitleCue & { index: number }> {
  const lastStartedIndex = lastStartedCueIndex(time);
  const centerIndex = lastStartedIndex === -1 ? 0 : lastStartedIndex;
  const start = Math.max(0, centerIndex - 3);
  const end = Math.min(cues.length, centerIndex + 4);
  return cues.slice(start, end).map((cue, index) => ({ ...cue, index: start + index }));
}

function nativeSubtitleText(): string {
  const textCueElements = visibleNativeCaptionElements('[class*="TextCue"]');
  const sourceElements = textCueElements.length > 0
    ? textCueElements
    : visibleNativeCaptionElements('[class*="CaptionWindow"]');
  return Array.from(new Set(sourceElements.map((element) => normalizedElementText(element)).filter(Boolean))).join('\n');
}

function visibleNativeCaptionElements(selector: string): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
    (element) =>
      element.closest('[data-hbo-dual-sub-menu]') === null &&
      element.closest('[data-hbo-dual-sub-overlay]') === null &&
      element.closest('[data-hbo-dual-sub-primary-overlay]') === null &&
      isElementVisible(element),
  );
}

function normalizedElementText(element: HTMLElement): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function debugTrack(track: SubtitleTrack) {
  const segments = segmentsForDebug(track);
  return {
    id: track.id,
    label: track.label,
    language: track.language,
    segmentCount: segments.length,
    variantCount: track.variants?.length ?? 1,
    firstSegment: debugSegment(segments[0]),
    lastSegment: debugSegment(segments.at(-1)),
    segments: segments.map(debugSegment),
  };
}

function segmentsForDebug(track: SubtitleTrack) {
  return track.variants === undefined
    ? track.segments
    : track.variants.flatMap((variant) => variant.segments);
}

function debugSegment(segment: ReturnType<typeof segmentsForDebug>[number] | undefined) {
  if (segment === undefined) {
    return null;
  }

  return {
    duration: segment.duration === undefined ? null : roundTime(segment.duration),
    presentationTime: segment.presentationTime === undefined ? null : roundTime(segment.presentationTime),
    mediaTime: segment.mediaTime === undefined ? null : roundTime(segment.mediaTime),
    url: segment.url,
    urlTail: urlTail(segment.url),
  };
}

function debugMenuOptions() {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-hbo-dual-sub-menu] [role="radio"]')).map((option) => ({
    label: option.getAttribute('aria-label') ?? normalizedElementText(option),
    checked: option.getAttribute('aria-checked') === 'true',
    trackId: option.dataset.hboDualSubTrackId ?? null,
    language: option.dataset.hboDualSubLanguage ?? null,
  }));
}

function urlTail(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.pathname.split('/').filter(Boolean).slice(-3).join('/');
  } catch {
    return url.split('/').filter(Boolean).slice(-3).join('/');
  }
}

function roundTime(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function ensureOverlay(): void {
  if (overlay !== undefined && overlay.isConnected) {
    syncOverlayHost();
    return;
  }

  if (overlayHost() === null) {
    return;
  }

  resetSecondaryLayoutPlaceholder();
  overlay = document.createElement('div');
  overlay.className = 'hbo-dual-sub-overlay';
  overlay.dataset.hboDualSubOverlay = 'true';
  applyOverlaySettings();
  syncOverlayHost();
}

function ensurePrimaryOverlay(): void {
  if (primaryOverlay !== undefined && primaryOverlay.isConnected) {
    syncOverlayHost();
    return;
  }

  if (overlayHost() === null) {
    return;
  }

  primaryOverlay = document.createElement('div');
  primaryOverlay.className = 'hbo-dual-sub-overlay hbo-dual-sub-primary-overlay';
  primaryOverlay.dataset.hboDualSubPrimaryOverlay = 'true';
  applyOverlaySettings();
  syncOverlayHost();
}

function applyOverlaySettings(): void {
  resetSecondaryLayoutPlaceholder();
  syncOverlayHost();
  applyOverlayStyles();
}

function applyOverlayStyles(): void {
  const placement = currentPlacement();

  if (overlay !== undefined) {
    applyTextOverlaySettings(overlay, subtitleSettings.secondaryTextScale);
    applyOverlayPlacement(overlay, placement, subtitleSettings.secondarySubtitlePlacement);
  }

  if (primaryOverlay !== undefined) {
    applyTextOverlaySettings(primaryOverlay, renderedPrimaryTextScale(subtitleSettings));
    applyOverlayPlacement(primaryOverlay, placement, 'bottom');
  }

  if (bottomStack !== undefined) {
    applyOverlayPlacement(bottomStack, placement, 'bottom');
    bottomStack.hidden = !shouldStackLowerSubtitles();
  }
}

function currentPlacement(): SubtitlePlacement {
  playerGeometry ??= measurePlayerGeometry();
  const position = subtitleSettings.secondaryBottomVh;
  return subtitlePlacement(
    playerGeometry,
    rendersSubtitlesAtBothEdges()
      ? separatePosition(position, playerGeometry.picture, [
          renderedPrimaryTextScale(subtitleSettings),
          subtitleSettings.secondaryTextScale,
        ])
      : position,
  );
}

function syncPlayerGeometryThrottled(): void {
  const now = window.performance.now();
  if (now - lastGeometryCheckAt < PLAYER_GEOMETRY_INTERVAL_MS) {
    return;
  }

  lastGeometryCheckAt = now;
  const geometry = measurePlayerGeometry();
  if (JSON.stringify(geometry) !== JSON.stringify(playerGeometry)) {
    playerGeometry = geometry;
    applyOverlayStyles();
  }
}

function measurePlayerGeometry(): PlayerGeometry {
  const player = playerContainer();
  const inPlayer = player !== null && overlayHost() === player;
  const frame = inPlayer
    ? player.getBoundingClientRect()
    : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  // Rectangles include any scale transform on the player, which then also applies to the subtitles inside it.
  const scale = (inPlayer && frame.width / player.offsetWidth) || 1;
  const frameHeight = frame.height / scale;
  const video = document.querySelector('video');
  const videoRect = video?.getBoundingClientRect();
  if (video === null || videoRect === undefined || videoRect.width === 0 || videoRect.height === 0) {
    return { picture: { left: 0, top: 0, width: frame.width / scale, height: frameHeight }, frameHeight };
  }

  const element = {
    left: (videoRect.left - frame.left) / scale,
    top: (videoRect.top - frame.top) / scale,
    width: videoRect.width / scale,
    height: videoRect.height / scale,
  };
  const controlsTop = visiblePlayerControlsTop();
  return {
    picture: pictureBox(element, video.videoWidth, video.videoHeight, getComputedStyle(video).objectFit),
    frameHeight,
    controlsTop: controlsTop === undefined ? undefined : (controlsTop - frame.top) / scale,
  };
}

function visiblePlayerControlsTop(): number | undefined {
  const tops = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="control_footer"]'))
    .filter((footer) => footer.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
    .map((footer) => footer.getBoundingClientRect().top);
  return tops.length === 0 ? undefined : Math.min(...tops);
}

function syncOverlayHost(): void {
  const host = overlayHost();
  if (host === null) {
    return;
  }

  if (shouldStackLowerSubtitles()) {
    const stack = ensureBottomStack(host);
    const stackedOverlays = [primaryOverlay, overlay].filter((element) => element !== undefined);
    // This runs every frame. Re-inserting settled overlays would keep waking the menu observer.
    if (stackedOverlays.some((element, index) => stack.children[index] !== element)) {
      stack.replaceChildren(...stackedOverlays);
    }
    return;
  }

  resetSecondaryLayoutPlaceholder();
  if (primaryOverlay !== undefined) {
    attachToHost(primaryOverlay, host);
  }

  if (overlay !== undefined) {
    attachToHost(overlay, host);
  }

  if (bottomStack !== undefined) {
    bottomStack.hidden = true;
  }
}

function attachToHost(element: HTMLElement, host: HTMLElement): void {
  const video = host.querySelector(':scope > video:last-of-type');
  const isAfterVideo =
    video === null || (video.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  if (element.parentElement === host && isAfterVideo) {
    return;
  }

  // Right after the video, so HBO's controls, previews, and menus stay above the subtitles.
  host.insertBefore(element, video?.nextSibling ?? null);
}

function playerContainer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="playerContainer"]:has(> video)');
}

function overlayHost(): HTMLElement | null {
  const fullscreenElement = document.fullscreenElement;
  const player = playerContainer();
  if (player !== null && (fullscreenElement === null || fullscreenElement.contains(player))) {
    return player;
  }

  if (fullscreenElement instanceof HTMLElement && !(fullscreenElement instanceof HTMLVideoElement)) {
    return fullscreenElement;
  }

  return document.body;
}

function shouldStackLowerSubtitles(): boolean {
  return (
    shouldUsePluginPrimary(subtitleSettings.primarySubtitleMode, primaryTrackId, primaryCues) &&
    selectedTrackId !== null &&
    subtitleSettings.secondarySubtitlePlacement === 'bottom'
  );
}

/** Goes by the chosen tracks, so that nothing moves while another main subtitle is loading. */
function rendersSubtitlesAtBothEdges(): boolean {
  return (
    primaryPluginModeEnabled() &&
    primaryTrackId !== null &&
    selectedTrackId !== null &&
    subtitleSettings.secondarySubtitlePlacement === 'top'
  );
}

function ensureBottomStack(host: HTMLElement): HTMLDivElement {
  if (bottomStack === undefined) {
    bottomStack = document.createElement('div');
    bottomStack.className = 'hbo-dual-sub-stack';
    bottomStack.dataset.hboDualSubStack = 'true';
    applyOverlayPlacement(bottomStack, currentPlacement(), 'bottom');
  }

  attachToHost(bottomStack, host);

  bottomStack.hidden = false;
  return bottomStack;
}

function applyOverlayPlacement(
  element: HTMLElement,
  placement: SubtitlePlacement,
  edge: 'top' | 'bottom',
): void {
  element.style.left = `${placement.center}px`;
  element.style.width = `${placement.width}px`;
  element.style.top = edge === 'top' ? `${placement.top}px` : 'auto';
  element.style.bottom = edge === 'bottom' ? `${placement.bottom}px` : 'auto';
}

function applyTextOverlaySettings(element: HTMLElement, textScale: number): void {
  const pictureWidth = playerGeometry?.picture.width ?? window.innerWidth;
  element.style.color = subtitleSettings.secondaryTextColor;
  element.style.opacity = subtitleSettings.secondaryTextOpacity.toFixed(2);
  element.style.fontSize = `${subtitleFontSizePx(pictureWidth, textScale)}px`;
  element.style.fontFamily = subtitleFontFamilyCss(subtitleSettings.subtitleFontFamily);
  element.style.webkitTextStrokeWidth = `${subtitleSettings.secondaryTextStroke.toFixed(2)}px`;
}

function findNativeSubtitlesGroup(): HTMLElement | undefined {
  const markedGroups = findMarkedSubtitlesGroups(document);
  const candidates = markedGroups.length > 0 ? markedGroups : findLabelledSubtitlesGroups();
  return candidates.find(isElementVisible) ?? candidates[0];
}

/** Used when HBO's markup changes. It only knows the English interface. */
function findLabelledSubtitlesGroups(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="radiogroup"]')).filter((group) => {
    if (group.closest('[data-hbo-dual-sub-menu]') !== null) {
      return false;
    }

    const label = group.getAttribute('aria-label') ?? '';
    if (/subtitles/i.test(label)) {
      return true;
    }

    const radioLabels = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]')).map((radio) =>
      (radio.getAttribute('aria-label') ?? radio.textContent ?? '').trim(),
    );

    return radioLabels.includes('Off') && radioLabels.some((radioLabel) => /English|Chinese|Thai|Malay|Indonesian/i.test(radioLabel));
  });
}

function isElementVisible(element: HTMLElement): boolean {
  if (element.getClientRects().length === 0) {
    return false;
  }

  let current: HTMLElement | null = element;
  while (current !== null) {
    const style = window.getComputedStyle(current);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    current = current.parentElement;
  }

  return true;
}

function sendToPage(message: ContentToPageMessage): void {
  window.postMessage(message, '*');
}

function isPageToContentMessage(value: unknown): value is PageToContentMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as PageToContentMessage).source === MESSAGE_SOURCE &&
    (value as PageToContentMessage).direction === 'page-to-content'
  );
}

function onDocumentReady(callback: () => void): void {
  if (document.body !== null) {
    callback();
    return;
  }

  document.addEventListener('DOMContentLoaded', callback, { once: true });
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
