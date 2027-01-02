# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.1] - 2027-01-02

### Changed

- Closed caption and forced tracks in the HBO Max `Secondary Subtitles` list are named by language, such as `English CC` and `Thai Forced`, instead of `English 2` and `Thai 2`.

### Fixed

- HBO Max subtitles no longer stay seconds off for a whole episode when its subtitles load while the previous video is still reported.
- The `Secondary Subtitles` list and `Matched style` no longer depend on HBO Max being shown in English.
- A Netflix tab keeps its own second subtitle choice, including Off, for the current title when another tab chooses a different language.
- On HBO Max, in `Matched style`, a second subtitle at the top no longer runs into the main subtitle at the bottom when `Screen position` is set high.

## [0.3.0] - 2027-01-02

### Added

- Added separate text sizes for the main and second subtitles in `Matched style`, in both popups.
- The popup preview now shows where the subtitles sit on the screen, and stays in view while you adjust the sliders.

### Changed

- Widened the text size range from 70%-160% to 50%-250%.
- HBO Max subtitles are now positioned by the visible picture instead of the whole window.
- Widened the HBO Max screen position range, from the edge of the screen up to the middle of the picture.
- Netflix subtitles now follow the whole screen position range on tall screens, where the upper end used to have no effect.
- Declared the minimum Chrome version each extension needs: 105 for HBO Max and 111 for Netflix.

### Fixed

- HBO Max subtitles no longer cover the progress bar, its preview image, or the audio and subtitle menu. They move up while the player controls are on screen.
- HBO Max selects your second language again after a title that does not offer it, instead of staying off until the page is reloaded.
- Lines from the previous HBO Max episode no longer appear while the next episode's second subtitle loads.
- HBO Max retries a subtitle segment that fails to download, instead of dropping the whole track.
- Choosing the same second Netflix language again retries it after a failed load.
- Stopped `Matched style` from re-inserting both Netflix subtitles on every frame.
- Text direction marks in WebVTT subtitles are applied instead of shown as `&lrm;` and `&rlm;`.

## [0.2.1] - 2027-01-02

### Fixed

- Restored `Matched style` on HBO Max for main subtitles whose menu name differs from the manifest (such as French, German, Japanese, Portuguese, and Spanish) or whose language also has a forced track (such as Thai).
- Stopped `Matched style` from re-running the HBO Max menu integration continuously while both subtitles share the lower area.

## [0.2.0] - 2027-01-01

### Added

- Added a second, independently packaged Manifest V3 extension for Netflix.
- Added current-player timed-text discovery with a per-title manifest cache and a Netflix player-session fallback.
- Added IMSC/TTML parsing for tick, clock, frame, and offset times, including line breaks and ruby handling.
- Added Netflix popup display settings and native-menu second-track selection, matched-style rendering, fullscreen overlays, and local debug snapshots.
- Added separate `dist/hbo` and `dist/netflix` build artifacts and CI packages.
- Added a sans-serif or serif font choice for extension-rendered subtitles in both popups.

### Changed

- Unified HBO Max and Netflix subtitle selection around a three-column audio, primary subtitle, and secondary subtitle layout.
- Kept Netflix second-track selection exclusively in the injected native-menu column instead of duplicating it in the popup.

### Fixed

- Restored the HBO Max extension after the player moved from `play.hbomax.com` to `www.hbomax.com` by running on both hosts ([#1](https://github.com/MultiSub/MultiSub/issues/1)).

## [0.1.1] - 2026-08-10

### Changed

- Combined the primary and secondary subtitle selectors into one scrollable column so the primary language list no longer collapses to only a few visible rows.
- Matched the secondary subtitle selector's type size, spacing, and selection mark to HBO Max's native subtitle controls.

### Fixed

- Prevented extension-owned menu updates from repeatedly rebuilding unchanged selector content, keeping the shared scroll position and focused option stable.

## [0.1.0] - 2026-08-10

### Added

- Added a user-selectable second official subtitle track for HBO Max playback.
- Added top and bottom placement, matched primary-subtitle rendering, and local appearance controls.
- Added support for normal and fullscreen playback using only subtitle tracks supplied by HBO Max.

[Unreleased]: https://github.com/MultiSub/MultiSub/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/MultiSub/MultiSub/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/MultiSub/MultiSub/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/MultiSub/MultiSub/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/MultiSub/MultiSub/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/MultiSub/MultiSub/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/MultiSub/MultiSub/tree/v0.1.0
