# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/MultiSub/MultiSub/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/MultiSub/MultiSub/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/MultiSub/MultiSub/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/MultiSub/MultiSub/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/MultiSub/MultiSub/tree/v0.1.0
