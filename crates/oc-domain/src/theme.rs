//! Theme tokens: pure-data port of baseline foundation/themeTokens.ts,
//! themes.ts, theme.ts (token resolution only; no DOM/CSS side effects) and the
//! token names used by styles.css. No global current-theme state: callers pass ThemeId.
//!
//! Count note (direct count at f5b7b65f): OC_THEME_TOKEN_KEYS has 186 keys =
//! 127 shared entries + 59 dark-only + 59 light-only (the shared/dark/light sets are
//! disjoint, so a resolved theme is their union). PARITY_INVENTORY.md section 2.5
//! describes this as '127 keys / 186 values'; that reads as transposed versus the
//! source files, so this module follows the source files themselves.
//!
//! The 34 continuous + 33 halfway transition lanes are taken directly from the
//! `html.oc-theme-transitioning` CSS rule and re-exported from `theme_transition`.
//! They are transition classes, not an extra 67-token derivation output from theme.ts.
pub use crate::theme_transition::*;
use std::collections::HashMap;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum ThemeId {
    #[default]
    Dark,
    Light,
}

pub const DEFAULT_THEME_ID: ThemeId = ThemeId::Dark;

impl ThemeId {
    pub fn as_str(self) -> &'static str {
        match self { ThemeId::Dark => "dark", ThemeId::Light => "light" }
    }
    pub fn parse(value: &str) -> Option<Self> {
        match value { "dark" => Some(ThemeId::Dark), "light" => Some(ThemeId::Light), _ => None }
    }
}

/// TS normalizeThemeId: unknown ids fall back to the default (dark); no logging here.
pub fn normalize_theme_id(value: &str) -> ThemeId { ThemeId::parse(value).unwrap_or(DEFAULT_THEME_ID) }

pub const THEME_TOKEN_KEYS: [&str; 186] = [
    "--oc-scrollbar-size", "--oc-scrollbar-thumb", "--oc-scrollbar-thumb-hover", "--oc-bg-base", "--oc-bg-surface", "--oc-bg-block",
    "--oc-bg-raised", "--oc-bg-hover", "--oc-bg-active", "--oc-bg-selected", "--oc-overlay-hover", "--oc-overlay-selected",
    "--oc-overlay-accent", "--oc-bg-input", "--oc-bg-accent", "--oc-bg-accent-hover", "--oc-bg-accent-subtle", "--oc-bg-danger-subtle",
    "--oc-bg-warning-subtle", "--oc-bg-success-subtle", "--oc-bg-glass", "--oc-bg-modal-backdrop", "--oc-opacity-disabled",
    "--oc-bg-glass-blur", "--oc-bg-glass-filter", "--oc-border-width", "--oc-border-default", "--oc-border-muted",
    "--oc-border-strong", "--oc-border-accent", "--oc-diff-added-border", "--oc-diff-removed-border", "--oc-diff-changed-border",
    "--oc-diff-divider", "--oc-accent", "--oc-accent-neighbor", "--oc-accent-fg", "--oc-accent-glow", "--oc-danger", "--oc-fg-default",
    "--oc-fg-muted", "--oc-fg-subtle", "--oc-fg-disabled", "--oc-fg-accent", "--oc-fg-success", "--oc-fg-warning", "--oc-fg-danger",
    "--oc-icon-default", "--oc-icon-muted", "--oc-icon-accent", "--oc-icon-success", "--oc-icon-active", "--oc-icon-warning",
    "--oc-icon-danger", "--oc-icon-size-sm", "--oc-icon-size-md", "--oc-icon-size-lg", "--oc-icon-size-display",
    "--oc-inline-key-height", "--oc-inline-key-padding-inline", "--oc-inline-key-highlight", "--oc-inline-key-lowlight",
    "--oc-inline-key-shadow-offset", "--oc-icon-file-opencard", "--oc-icon-file-json", "--oc-icon-file-markdown",
    "--oc-icon-file-typescript", "--oc-icon-file-javascript", "--oc-icon-file-vue", "--oc-icon-file-html", "--oc-icon-file-css",
    "--oc-icon-file-image", "--oc-icon-file-config", "--oc-icon-folder", "--oc-icon-block-text", "--oc-icon-block-markdown",
    "--oc-icon-block-image", "--oc-icon-block-qrcode", "--oc-icon-block-shape", "--oc-icon-block-simple-container",
    "--oc-icon-block-flow-container", "--oc-font-sans", "--oc-font-mono", "--oc-font-numeric", "--oc-text-xs", "--oc-text-sm",
    "--oc-text-base", "--oc-text-lg", "--oc-text-xl", "--oc-font-preview-size", "--oc-space-2xs", "--oc-space-xs", "--oc-space-sm",
    "--oc-space-md", "--oc-space-lg", "--oc-indent-step", "--oc-size-sm", "--oc-size-md", "--oc-size-lg", "--oc-viewport-status-size",
    "--oc-color-picker-plane-height", "--oc-color-channel-track-height", "--oc-color-channel-handle-width",
    "--oc-color-channel-handle-height", "--oc-color-channel-handle-border-width", "--oc-color-channel-handle-border-color",
    "--oc-color-channel-handle-shadow", "--oc-list-max-height-sm", "--oc-content-width-md", "--oc-settings-preview-height-lg",
    "--oc-settings-preview-height-md", "--oc-settings-preview-shrink-distance", "--oc-settings-preview-glass-opacity-min",
    "--oc-settings-preview-glass-opacity-max", "--oc-z-settings-preview", "--oc-album-card-min-width", "--oc-album-tile-min-width",
    "--oc-resource-control-width", "--oc-welcome-cover-tile-width", "--oc-welcome-cover-tile-aspect-ratio",
    "--oc-welcome-cover-wall-perspective", "--oc-welcome-cover-wall-rotate-x", "--oc-welcome-cover-wall-rotate-y",
    "--oc-welcome-cover-wall-scale", "--oc-welcome-cover-wall-blur", "--oc-welcome-cover-wall-opacity",
    "--oc-welcome-hero-text-shadow", "--oc-welcome-background-mask", "--oc-welcome-cover-tile-emphasis-opacity",
    "--oc-welcome-cover-tile-emphasis-scale", "--oc-welcome-cover-wall-duration", "--oc-z-shell-floating-control",
    "--oc-z-drag-preview", "--oc-z-popover", "--oc-z-file-drop", "--oc-z-tooltip", "--oc-dialog-width-sm", "--oc-dialog-width-md",
    "--oc-dialog-width-lg", "--oc-dialog-width-xl", "--oc-dialog-height-sm", "--oc-dialog-height-md", "--oc-dialog-height-lg",
    "--oc-dialog-height-workspace", "--oc-dialog-max-height", "--oc-dialog-sidebar-width", "--oc-dialog-sidebar-handle-width",
    "--oc-action-padding", "--oc-z-modal", "--oc-z-overlay-toolbar", "--oc-viewport-dot-pattern", "--oc-viewport-dot-size",
    "--oc-viewport-dot-position", "--oc-viewport-alignment-snap-distance", "--oc-viewport-alignment-snap-release-distance",
    "--oc-property-row-height", "--oc-property-row-expanded-height", "--oc-sidebar-tree-min-height", "--oc-table-row-height",
    "--oc-data-grid-key-column-width", "--oc-data-grid-column-width", "--oc-data-grid-column-min-width",
    "--oc-data-grid-column-max-width", "--oc-data-grid-tail-column-width", "--oc-data-grid-column-resize-step",
    "--oc-data-grid-bg-inherited", "--oc-data-grid-preload-block-distance", "--oc-data-grid-preload-inline-distance",
    "--oc-data-grid-z-sticky-column", "--oc-data-grid-z-sticky-header", "--oc-data-grid-z-corner", "--oc-radius-control",
    "--oc-radius-surface", "--oc-radius-pill", "--oc-shadow-sm", "--oc-shadow-md", "--oc-shadow-lg", "--oc-duration-quick",
    "--oc-duration", "--oc-duration-layout", "--oc-duration-theme", "--oc-skeleton-duration", "--oc-viewport-status-duration",
    "--oc-overflow-text-duration", "--oc-ease", "--oc-focus-ring",
];

/// The only user-editable color seeds in the baseline.
pub const EDITABLE_THEME_COLOR_KEYS: [&str; 3] = ["--oc-accent", "--oc-bg-base", "--oc-fg-default"];

pub const SHARED_THEME_TOKENS: [(&str, &str); 127] = [
    ("--oc-scrollbar-size", "8px"), ("--oc-opacity-disabled", "0.5"), ("--oc-bg-accent", "#9045F9"), ("--oc-bg-glass-blur", "18px"),
    ("--oc-bg-glass-filter", "blur(var(--oc-bg-glass-blur)) saturate(120%)"),
    ("--oc-overlay-hover", "linear-gradient(var(--oc-bg-hover), var(--oc-bg-hover))"),
    ("--oc-overlay-selected", "linear-gradient(var(--oc-bg-selected), var(--oc-bg-selected))"),
    ("--oc-overlay-accent", "linear-gradient(var(--oc-bg-accent-subtle), var(--oc-bg-accent-subtle))"),
    ("--oc-border-accent", "#9045F9"), ("--oc-diff-added-border", "#35C759"), ("--oc-diff-removed-border", "#FF453A"),
    ("--oc-diff-changed-border", "var(--oc-icon-warning)"),
    ("--oc-diff-divider", "color-mix(in srgb, var(--oc-border-strong) 68%, transparent)"), ("--oc-accent", "#9045F9"),
    ("--oc-accent-neighbor", "#60A2FF"), ("--oc-accent-fg", "#f5f2ff"), ("--oc-icon-default", "currentColor"),
    ("--oc-icon-size-sm", "12px"), ("--oc-icon-size-md", "16px"), ("--oc-icon-size-lg", "20px"), ("--oc-icon-size-display", "40px"),
    ("--oc-inline-key-height", "18px"), ("--oc-inline-key-padding-inline", "5px"),
    ("--oc-inline-key-highlight", "color-mix(in srgb, var(--oc-fg-default) 18%, transparent)"),
    ("--oc-inline-key-lowlight", "color-mix(in srgb, var(--oc-border-strong) 46%, transparent)"),
    ("--oc-inline-key-shadow-offset", "3px"),
    ("--oc-font-sans", concat!("\"Segoe UI Variable Text\", \"SF Pro Text\", \"PingFang SC\", ",
    "\"Microsoft YaHei UI\", \"Noto Sans CJK SC\", sans-serif")),
    ("--oc-font-mono", "\"Cascadia Code\", \"JetBrains Mono\", \"SF Mono\", \"Consolas\", \"Fira Code\", monospace"),
    ("--oc-font-numeric", "\"OpenCard Numeric\", \"Cascadia Code\", \"SF Mono\", \"Consolas\", monospace"), ("--oc-text-xs", "10px"),
    ("--oc-text-sm", "11px"), ("--oc-text-base", "12px"), ("--oc-text-lg", "13px"), ("--oc-text-xl", "16px"),
    ("--oc-font-preview-size", "48px"), ("--oc-space-2xs", "4px"), ("--oc-space-xs", "6px"), ("--oc-space-sm", "8px"),
    ("--oc-space-md", "12px"), ("--oc-space-lg", "16px"), ("--oc-indent-step", "12px"), ("--oc-size-sm", "22px"),
    ("--oc-size-md", "28px"), ("--oc-size-lg", "36px"), ("--oc-viewport-status-size", "132px"),
    ("--oc-color-picker-plane-height", "132px"), ("--oc-color-channel-track-height", "12px"),
    ("--oc-color-channel-handle-width", "8px"), ("--oc-color-channel-handle-height", "16px"),
    ("--oc-color-channel-handle-border-width", "2px"), ("--oc-color-channel-handle-border-color", "#FFFFFF"),
    ("--oc-color-channel-handle-shadow", "0 0 0 1px rgb(0 0 0 / 55%)"), ("--oc-list-max-height-sm", "144px"),
    ("--oc-content-width-md", "720px"), ("--oc-settings-preview-height-lg", "360px"), ("--oc-settings-preview-height-md", "240px"),
    ("--oc-settings-preview-shrink-distance", "240px"), ("--oc-settings-preview-glass-opacity-min", "0"),
    ("--oc-settings-preview-glass-opacity-max", "1"), ("--oc-z-settings-preview", "2"), ("--oc-album-card-min-width", "168px"),
    ("--oc-album-tile-min-width", "96px"), ("--oc-resource-control-width", "200px"), ("--oc-welcome-cover-tile-width", "168px"),
    ("--oc-welcome-cover-tile-aspect-ratio", "1 / 1.4142"), ("--oc-welcome-cover-wall-perspective", "900px"),
    ("--oc-welcome-cover-wall-rotate-x", "6deg"), ("--oc-welcome-cover-wall-rotate-y", "-9deg"),
    ("--oc-welcome-cover-wall-scale", "1.2"), ("--oc-welcome-cover-wall-blur", "9px"), ("--oc-welcome-cover-wall-opacity", "0.5"),
    ("--oc-welcome-hero-text-shadow", "0 1px 3px color-mix(in srgb, var(--oc-bg-base) 82%, transparent)"),
    ("--oc-welcome-background-mask", "radial-gradient(ellipse at center, #000 0%, #000 52%, transparent 100%)"),
    ("--oc-welcome-cover-tile-emphasis-opacity", "0.92"), ("--oc-welcome-cover-tile-emphasis-scale", "1.18"),
    ("--oc-welcome-cover-wall-duration", "240s"), ("--oc-z-shell-floating-control", "10"), ("--oc-z-drag-preview", "20"),
    ("--oc-z-popover", "100"), ("--oc-z-file-drop", "200"), ("--oc-z-tooltip", "2000"), ("--oc-dialog-width-sm", "360px"),
    ("--oc-dialog-width-md", "520px"), ("--oc-dialog-width-lg", "720px"), ("--oc-dialog-width-xl", "860px"),
    ("--oc-dialog-height-sm", "240px"), ("--oc-dialog-height-md", "360px"), ("--oc-dialog-height-lg", "560px"),
    ("--oc-dialog-height-workspace", "720px"), ("--oc-dialog-max-height", "720px"), ("--oc-dialog-sidebar-width", "320px"),
    ("--oc-dialog-sidebar-handle-width", "8px"), ("--oc-action-padding", "var(--oc-space-xs)"), ("--oc-z-modal", "1000"),
    ("--oc-z-overlay-toolbar", "3"),
    ("--oc-viewport-dot-pattern", concat!("radial-gradient(circle at center, color-mix(in srgb, ",
    "var(--oc-fg-subtle) 38%, transparent) 1px, transparent 1.25px)")),
    ("--oc-viewport-dot-size", "18px 18px"), ("--oc-viewport-dot-position", "9px 9px"),
    ("--oc-viewport-alignment-snap-distance", "8px"), ("--oc-viewport-alignment-snap-release-distance", "12px"),
    ("--oc-property-row-height", "28px"), ("--oc-property-row-expanded-height", "112px"), ("--oc-sidebar-tree-min-height", "96px"),
    ("--oc-table-row-height", "32px"), ("--oc-data-grid-key-column-width", "232px"), ("--oc-data-grid-column-width", "260px"),
    ("--oc-data-grid-column-min-width", "180px"), ("--oc-data-grid-column-max-width", "520px"),
    ("--oc-data-grid-tail-column-width", "40px"), ("--oc-data-grid-column-resize-step", "16px"),
    ("--oc-data-grid-preload-block-distance", "240px"), ("--oc-data-grid-preload-inline-distance", "520px"),
    ("--oc-data-grid-z-sticky-column", "3"), ("--oc-data-grid-z-sticky-header", "4"), ("--oc-data-grid-z-corner", "5"),
    ("--oc-radius-control", "6px"), ("--oc-radius-surface", "12px"), ("--oc-radius-pill", "999px"), ("--oc-border-width", "1px"),
    ("--oc-duration-quick", "100ms"), ("--oc-duration", "150ms"), ("--oc-duration-layout", "220ms"), ("--oc-duration-theme", "1200ms"),
    ("--oc-skeleton-duration", "1200ms"), ("--oc-viewport-status-duration", "1200ms"), ("--oc-overflow-text-duration", "4s"),
    ("--oc-ease", "cubic-bezier(0.2, 0, 0, 1)"),
];

/// Dark-only entries (disjoint from SHARED_THEME_TOKENS).
pub const DARK_THEME_TOKENS: [(&str, &str); 59] = [
    ("--oc-scrollbar-thumb", "rgba(156, 156, 156, 0.32)"), ("--oc-scrollbar-thumb-hover", "rgba(186, 186, 186, 0.48)"),
    ("--oc-bg-base", "#1e1e1e"), ("--oc-data-grid-bg-inherited", "var(--oc-bg-base)"), ("--oc-bg-surface", "#252526"),
    ("--oc-bg-block", "#222223"), ("--oc-bg-raised", "#2d2d2d"), ("--oc-bg-hover", "rgba(255, 255, 255, 0.04)"),
    ("--oc-bg-active", "rgba(162, 96, 255, 0.22)"), ("--oc-bg-selected", "rgba(162, 96, 255, 0.16)"), ("--oc-bg-input", "#3c3c3c"),
    ("--oc-bg-accent-hover", "rgba(162, 96, 255, 0.92)"), ("--oc-bg-accent-subtle", "rgba(162, 96, 255, 0.12)"),
    ("--oc-bg-danger-subtle", "rgba(241, 76, 76, 0.12)"), ("--oc-bg-warning-subtle", "rgba(210, 153, 34, 0.12)"),
    ("--oc-bg-success-subtle", "rgba(63, 185, 80, 0.12)"), ("--oc-bg-glass", "rgba(28, 28, 28, 0.76)"),
    ("--oc-bg-modal-backdrop", "rgba(15, 15, 15, 0.68)"), ("--oc-border-default", "#3a3d41"), ("--oc-border-muted", "#333333"),
    ("--oc-border-strong", "#51555b"), ("--oc-accent-glow", "rgba(162, 96, 255, 0.28)"), ("--oc-danger", "#f14c4c"),
    ("--oc-fg-default", "#cccccc"), ("--oc-fg-muted", "#888888"), ("--oc-fg-subtle", "#666666"), ("--oc-fg-disabled", "#6f6f6f"),
    ("--oc-fg-accent", "#b8b0ff"), ("--oc-fg-success", "#3fb950"), ("--oc-fg-warning", "#d29922"), ("--oc-fg-danger", "#f85149"),
    ("--oc-icon-muted", "#8b949e"), ("--oc-icon-accent", "#9b90ff"), ("--oc-icon-success", "#3fb950"),
    ("--oc-icon-active", "currentColor"), ("--oc-icon-warning", "#d29922"), ("--oc-icon-danger", "#f85149"),
    ("--oc-icon-file-opencard", "oklch(77% 0.16 70)"), ("--oc-icon-file-json", "oklch(80% 0.14 88)"),
    ("--oc-icon-file-markdown", "oklch(68% 0.02 255)"), ("--oc-icon-file-typescript", "oklch(70% 0.15 255)"),
    ("--oc-icon-file-javascript", "oklch(84% 0.17 102)"), ("--oc-icon-file-vue", "oklch(72% 0.14 160)"),
    ("--oc-icon-file-html", "oklch(70% 0.18 36)"), ("--oc-icon-file-css", "oklch(68% 0.14 245)"),
    ("--oc-icon-file-image", "oklch(71% 0.18 305)"), ("--oc-icon-file-config", "oklch(72% 0.14 170)"),
    ("--oc-icon-folder", "oklch(78% 0.15 85)"), ("--oc-icon-block-text", "oklch(72% 0.14 253)"),
    ("--oc-icon-block-markdown", "oklch(71% 0.15 292)"), ("--oc-icon-block-image", "oklch(71% 0.18 320)"),
    ("--oc-icon-block-qrcode", "oklch(76% 0.12 200)"), ("--oc-icon-block-shape", "oklch(78% 0.14 85)"),
    ("--oc-icon-block-simple-container", "oklch(76% 0.17 145)"), ("--oc-icon-block-flow-container", "oklch(75% 0.15 38)"),
    ("--oc-shadow-sm", "0 1px 2px rgba(0, 0, 0, 0.18)"), ("--oc-shadow-md", "0 4px 12px rgba(0, 0, 0, 0.28)"),
    ("--oc-shadow-lg", "0 10px 28px rgba(0, 0, 0, 0.32)"), ("--oc-focus-ring", "0 0 0 2px rgba(162, 96, 255, 0.4)"),
];

/// Light-only entries (disjoint from SHARED_THEME_TOKENS); same keys as the dark set.
pub const LIGHT_THEME_TOKENS: [(&str, &str); 59] = [
    ("--oc-scrollbar-thumb", "rgba(96, 108, 138, 0.3)"), ("--oc-scrollbar-thumb-hover", "rgba(72, 84, 116, 0.46)"),
    ("--oc-bg-base", "#f5f6fb"), ("--oc-data-grid-bg-inherited", "var(--oc-bg-base)"), ("--oc-bg-surface", "#ffffff"),
    ("--oc-bg-block", "#fbfbfd"), ("--oc-bg-raised", "#f8f9fd"), ("--oc-bg-hover", "rgba(31, 36, 48, 0.05)"),
    ("--oc-bg-active", "rgba(162, 96, 255, 0.18)"), ("--oc-bg-selected", "rgba(162, 96, 255, 0.12)"), ("--oc-bg-input", "#ffffff"),
    ("--oc-bg-accent-hover", "rgba(162, 96, 255, 0.84)"), ("--oc-bg-accent-subtle", "rgba(162, 96, 255, 0.1)"),
    ("--oc-bg-danger-subtle", "rgba(209, 67, 67, 0.1)"), ("--oc-bg-warning-subtle", "rgba(183, 126, 24, 0.1)"),
    ("--oc-bg-success-subtle", "rgba(31, 157, 104, 0.1)"), ("--oc-bg-glass", "rgba(245, 247, 253, 0.52)"),
    ("--oc-bg-modal-backdrop", "rgba(31, 36, 48, 0.38)"), ("--oc-border-default", "#e3e6f2"), ("--oc-border-muted", "#eceef5"),
    ("--oc-border-strong", "#d0d4e3"), ("--oc-accent-glow", "rgba(162, 96, 255, 0.35)"), ("--oc-danger", "#d14343"),
    ("--oc-fg-default", "#1f2430"), ("--oc-fg-muted", "#6d7487"), ("--oc-fg-subtle", "#a0a6b7"), ("--oc-fg-disabled", "#b8bcc9"),
    ("--oc-fg-accent", "#5a4fd6"), ("--oc-fg-success", "#1f9d68"), ("--oc-fg-warning", "#b77e18"), ("--oc-fg-danger", "#cf4444"),
    ("--oc-icon-muted", "#7f879a"), ("--oc-icon-accent", "#5b6de8"), ("--oc-icon-success", "#1f9d68"),
    ("--oc-icon-active", "currentColor"), ("--oc-icon-warning", "#b77e18"), ("--oc-icon-danger", "#cf4444"),
    ("--oc-icon-file-opencard", "oklch(74% 0.125 65)"), ("--oc-icon-file-json", "oklch(76% 0.11 85)"),
    ("--oc-icon-file-markdown", "oklch(70% 0.028 265)"), ("--oc-icon-file-typescript", "oklch(67% 0.165 260)"),
    ("--oc-icon-file-javascript", "oklch(77% 0.12 100)"), ("--oc-icon-file-vue", "oklch(70% 0.11 158)"),
    ("--oc-icon-file-html", "oklch(70% 0.155 34)"), ("--oc-icon-file-css", "oklch(68% 0.13 250)"),
    ("--oc-icon-file-image", "oklch(70% 0.185 305)"), ("--oc-icon-file-config", "oklch(69% 0.093 175)"),
    ("--oc-icon-folder", "oklch(77% 0.14 85)"), ("--oc-icon-block-text", "oklch(70% 0.18 263)"),
    ("--oc-icon-block-markdown", "oklch(69% 0.18 290)"), ("--oc-icon-block-image", "oklch(71% 0.2 320)"),
    ("--oc-icon-block-qrcode", "oklch(71% 0.088 200)"), ("--oc-icon-block-shape", "oklch(73% 0.1 75)"),
    ("--oc-icon-block-simple-container", "oklch(69% 0.14 145)"), ("--oc-icon-block-flow-container", "oklch(72% 0.155 38)"),
    ("--oc-shadow-sm", "0 1px 2px rgba(31, 36, 48, 0.1)"), ("--oc-shadow-md", "0 4px 12px rgba(31, 36, 48, 0.14)"),
    ("--oc-shadow-lg", "0 10px 28px rgba(31, 36, 48, 0.18)"), ("--oc-focus-ring", "0 0 0 2px rgba(162, 96, 255, 0.5)"),
];

pub fn theme_specific_tokens(theme_id: ThemeId) -> &'static [(&'static str, &'static str)] {
    match theme_id { ThemeId::Dark => &DARK_THEME_TOKENS, ThemeId::Light => &LIGHT_THEME_TOKENS }
}

/// Registry value before any override/derivation: theme-specific entry, else shared entry.
pub fn base_theme_token(theme_id: ThemeId, key: &str) -> Option<&'static str> {
    theme_specific_tokens(theme_id).iter().find(|(k, _)| *k == key).map(|(_, v)| *v)
        .or_else(|| SHARED_THEME_TOKENS.iter().find(|(k, _)| *k == key).map(|(_, v)| *v))
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ThemeColorOverrides {
    pub accent: Option<String>,
    pub bg_base: Option<String>,
    pub fg_default: Option<String>,
}

impl ThemeColorOverrides {
    pub fn get(&self, key: &str) -> Option<&str> {
        match key {
            "--oc-accent" => self.accent.as_deref(),
            "--oc-bg-base" => self.bg_base.as_deref(),
            "--oc-fg-default" => self.fg_default.as_deref(),
            _ => None,
        }
    }
    /// Stores a seed value; returns false for non-editable keys. Resolution (like TS)
    /// applies a stored value only when it parses as #RRGGBB.
    pub fn set(&mut self, key: &str, value: &str) -> bool {
        match key {
            "--oc-accent" => self.accent = Some(value.to_string()),
            "--oc-bg-base" => self.bg_base = Some(value.to_string()),
            "--oc-fg-default" => self.fg_default = Some(value.to_string()),
            _ => return false,
        }
        true
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct ThemeTypography {
    pub font_family: Option<String>,
    pub base_font_size: Option<f64>,
}

pub const MIN_BASE_FONT_SIZE: i32 = 13;
pub const MAX_BASE_FONT_SIZE: i32 = 19;
pub const DEFAULT_BASE_FONT_SIZE: i32 = 13;

pub fn clamp_base_font_size(value: Option<f64>) -> i32 {
    match value {
        Some(v) if v.is_finite() => (v.round() as i32).clamp(MIN_BASE_FONT_SIZE, MAX_BASE_FONT_SIZE),
        _ => DEFAULT_BASE_FONT_SIZE,
    }
}

/// TS resolveFontStack: 'system'/unset uses the fallback; otherwise each ';'-separated
/// family is sanitized, quoted, and prepended to the fallback stack.
pub fn resolve_font_stack(font_family: Option<&str>, fallback: &str) -> String {
    let Some(families) = font_family.filter(|f| !f.is_empty() && *f != "system") else {
        return fallback.to_string();
    };
    let bs = char::from(92u8);
    let dq = char::from(34u8);
    let quoted: Vec<String> = families.split(';').map(|item| item.trim()).filter(|item| !item.is_empty())
        .map(|item| item.chars().filter(|c| (*c as u32) >= 0x20 && (*c as u32) != 0x7f).collect::<String>())
        .map(|item| item.replace(bs, &bs.to_string().repeat(2)).replace(dq, &format!("{bs}{dq}")))
        .filter(|item| !item.is_empty())
        .map(|item| format!("{dq}{item}{dq}")).collect();
    if quoted.is_empty() { fallback.to_string() } else { format!("{}, {fallback}", quoted.join(", ")) }
}

pub type Rgb = [u8; 3];
type RgbF = [f64; 3];

const DARK_READABLE_FOREGROUND: Rgb = [31, 36, 48];
const LIGHT_READABLE_FOREGROUND: Rgb = [245, 242, 255];
const FOREGROUND_THEME_BIAS: f64 = 1.2;

/// TS parseHex: exactly #RRGGBB (case-insensitive); anything else returns None.
pub fn parse_hex_color(value: &str) -> Option<Rgb> {
    let b = value.as_bytes();
    if b.len() != 7 || b[0] != b'#' { return None; }
    let hex = |i: usize| (b[i] as char).to_digit(16).map(|d| d as u8);
    Some([hex(1)? * 16 + hex(2)?, hex(3)? * 16 + hex(4)?, hex(5)? * 16 + hex(6)?])
}

fn to_hex(channels: RgbF) -> String {
    let up = |c: f64| c.round().clamp(0.0, 255.0) as u8;
    format!("#{:02X}{:02X}{:02X}", up(channels[0]), up(channels[1]), up(channels[2]))
}

/// TS withAlpha: appends the alpha byte to the upper-cased color string, no validation.
pub fn with_alpha(color: &str, alpha: f64) -> String {
    format!("{}{:02X}", color.to_uppercase(), (alpha * 255.0).round() as i64)
}

fn luminance_f(channels: RgbF) -> f64 {
    let lin = |c: f64| { let v = c / 255.0; if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) } };
    lin(channels[0]) * 0.2126 + lin(channels[1]) * 0.7152 + lin(channels[2]) * 0.0722
}

pub fn relative_luminance(rgb: Rgb) -> f64 { luminance_f(rgb.map(f64::from)) }

fn contrast_f(a: RgbF, b: RgbF) -> f64 {
    let (hi, lo) = (luminance_f(a).max(luminance_f(b)), luminance_f(a).min(luminance_f(b)));
    (hi + 0.05) / (lo + 0.05)
}

pub fn contrast_ratio(a: Rgb, b: Rgb) -> f64 { contrast_f(a.map(f64::from), b.map(f64::from)) }

fn mix_rgb(a: RgbF, b: RgbF, amount: f64) -> RgbF {
    [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount]
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ForegroundTone { Dark, Light }

/// TS getReadableForegroundTone: non-hex input is treated as black; active theme bias 1.2.
pub fn readable_foreground_tone(value: &str, theme_id: ThemeId) -> ForegroundTone {
    let color = parse_hex_color(value).unwrap_or([0, 0, 0]).map(f64::from);
    let dark_c = contrast_f(DARK_READABLE_FOREGROUND.map(f64::from), color);
    let light_c = contrast_f(LIGHT_READABLE_FOREGROUND.map(f64::from), color);
    match theme_id {
        ThemeId::Light => if light_c * FOREGROUND_THEME_BIAS >= dark_c { ForegroundTone::Light } else { ForegroundTone::Dark },
        ThemeId::Dark => if dark_c * FOREGROUND_THEME_BIAS >= light_c { ForegroundTone::Dark } else { ForegroundTone::Light },
    }
}

pub fn readable_foreground_color(value: &str, theme_id: ThemeId) -> String {
    let fg = if readable_foreground_tone(value, theme_id) == ForegroundTone::Dark {
        DARK_READABLE_FOREGROUND
    } else { LIGHT_READABLE_FOREGROUND };
    to_hex(fg.map(f64::from))
}

/// TS deriveAccentNeighborColor: HSL hue rotation (default -50 degrees). Non-hex
/// input is returned unchanged.
pub fn derive_accent_neighbor_color(value: &str, angle_degrees: f64) -> String {
    let Some(rgb) = parse_hex_color(value) else { return value.to_string() };
    let (r, g, b) = (f64::from(rgb[0]) / 255.0, f64::from(rgb[1]) / 255.0, f64::from(rgb[2]) / 255.0);
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let delta = max - min;
    let lightness = (max + min) / 2.0;
    let saturation = if delta == 0.0 { 0.0 } else { delta / (1.0 - (2.0 * lightness - 1.0).abs()) };
    let mut hue = 0.0;
    if delta > 0.0 {
        hue = if max == r { ((g - b) / delta) % 6.0 } else if max == g { (b - r) / delta + 2.0 }
            else { (r - g) / delta + 4.0 };
        hue *= 60.0;
    }
    hue = (hue + 360.0 + angle_degrees % 360.0) % 360.0;
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let sector = hue / 60.0;
    let secondary = chroma * (1.0 - ((sector % 2.0) - 1.0).abs());
    let offset = lightness - chroma / 2.0;
    let base: RgbF = if sector < 1.0 { [chroma, secondary, 0.0] }
        else if sector < 2.0 { [secondary, chroma, 0.0] }
        else if sector < 3.0 { [0.0, chroma, secondary] }
        else if sector < 4.0 { [0.0, secondary, chroma] }
        else if sector < 5.0 { [secondary, 0.0, chroma] }
        else { [chroma, 0.0, secondary] };
    to_hex(base.map(|c| (c + offset) * 255.0))
}

fn readable_accent(accent: RgbF, background: RgbF) -> String {
    if contrast_f(accent, background) >= 4.5 { return to_hex(accent); }
    let dark_f = DARK_READABLE_FOREGROUND.map(f64::from);
    let light_f = LIGHT_READABLE_FOREGROUND.map(f64::from);
    let target = if contrast_f(dark_f, background) >= contrast_f(light_f, background) { dark_f } else { light_f };
    for i in 1..=10 {
        let candidate = mix_rgb(accent, target, f64::from(i) * 0.1);
        if contrast_f(candidate, background) >= 4.5 { return to_hex(candidate); }
    }
    to_hex(target)
}

fn get_token(values: &[String], index: &HashMap<&str, usize>, key: &str) -> String {
    index.get(key).map(|&i| values[i].clone()).unwrap_or_default()
}

fn set_token(values: &mut [String], index: &HashMap<&str, usize>, key: &str, value: String) {
    if let Some(&i) = index.get(key) { values[i] = value; }
}

/// TS resolveOcThemeTokens: registry values, then editable-seed overrides, then the
/// typography ladder (7 assignments), base-surface mixes (4, only on a bg-base
/// override), base/foreground contrast mixes (10, only on a bg-base/fg-default
/// override), and the accent derivation (neighbor + 11 assignments).
/// Returns pairs in THEME_TOKEN_KEYS order. One deliberate divergence: if both the
/// accent surface and the base fail to parse (TS would dereference null), black is used.
pub fn resolve_theme_tokens(
    theme_id: ThemeId,
    overrides: &ThemeColorOverrides,
    accent_neighbor_angle: f64,
    typography: &ThemeTypography,
) -> Vec<(&'static str, String)> {
    let index: HashMap<&str, usize> = THEME_TOKEN_KEYS.iter().enumerate().map(|(i, k)| (*k, i)).collect();
    let mut values: Vec<String> = THEME_TOKEN_KEYS.iter()
        .map(|k| base_theme_token(theme_id, k).unwrap_or("").to_string()).collect();
    for key in EDITABLE_THEME_COLOR_KEYS {
        if let Some(v) = overrides.get(key) {
            if parse_hex_color(v).is_some() { set_token(&mut values, &index, key, v.to_string()); }
        }
    }
    let base_font = clamp_base_font_size(typography.base_font_size);
    let fallback_sans = get_token(&values, &index, "--oc-font-sans");
    set_token(&mut values, &index, "--oc-font-sans",
        resolve_font_stack(typography.font_family.as_deref(), &fallback_sans));
    set_token(&mut values, &index, "--oc-text-xs", format!("{}px", base_font - 2));
    set_token(&mut values, &index, "--oc-text-sm", format!("{}px", base_font - 1));
    set_token(&mut values, &index, "--oc-text-base", format!("{base_font}px"));
    set_token(&mut values, &index, "--oc-text-lg", format!("{}px", base_font + 1));
    set_token(&mut values, &index, "--oc-text-xl", format!("{}px", (f64::from(base_font) * 4.0 / 3.0).round() as i32));
    set_token(&mut values, &index, "--oc-font-preview-size", format!("{}px", base_font * 4));

    let base_value = get_token(&values, &index, "--oc-bg-base");
    let foreground_value = get_token(&values, &index, "--oc-fg-default");
    let base = parse_hex_color(&base_value);
    let foreground = parse_hex_color(&foreground_value);
    let uses_light_fg = readable_foreground_tone(&base_value, theme_id) == ForegroundTone::Light;
    let white: RgbF = [255.0, 255.0, 255.0];
    let black: RgbF = [0.0, 0.0, 0.0];
    let has_seed = |v: &Option<String>| v.as_deref().is_some_and(|t| !t.is_empty());

    if let (Some(base_rgb), true) = (base, has_seed(&overrides.bg_base)) {
        let base_f = base_rgb.map(f64::from);
        set_token(&mut values, &index, "--oc-bg-surface",
            to_hex(mix_rgb(base_f, white, if uses_light_fg { 0.045 } else { 0.7 })));
        let surface = parse_hex_color(&get_token(&values, &index, "--oc-bg-surface")).map(|c| c.map(f64::from));
        if let Some(surface_f) = surface {
            set_token(&mut values, &index, "--oc-bg-block", to_hex(mix_rgb(base_f, surface_f, 0.5)));
        }
        set_token(&mut values, &index, "--oc-bg-raised",
            to_hex(mix_rgb(base_f, white, if uses_light_fg { 0.09 } else { 0.35 })));
        set_token(&mut values, &index, "--oc-bg-input",
            to_hex(mix_rgb(base_f, white, if uses_light_fg { 0.14 } else { 0.72 })));
    }

    if let (Some(base_rgb), Some(fg_rgb)) = (base, foreground) {
        if has_seed(&overrides.bg_base) || has_seed(&overrides.fg_default) {
            let (base_f, fg_f) = (base_rgb.map(f64::from), fg_rgb.map(f64::from));
            set_token(&mut values, &index, "--oc-bg-hover",
                with_alpha(&foreground_value, if uses_light_fg { 0.06 } else { 0.05 }));
            set_token(&mut values, &index, "--oc-border-muted", to_hex(mix_rgb(base_f, fg_f, 0.1)));
            set_token(&mut values, &index, "--oc-border-default", to_hex(mix_rgb(base_f, fg_f, 0.16)));
            set_token(&mut values, &index, "--oc-border-strong", to_hex(mix_rgb(base_f, fg_f, 0.28)));
            set_token(&mut values, &index, "--oc-fg-muted", to_hex(mix_rgb(fg_f, base_f, 0.4)));
            set_token(&mut values, &index, "--oc-fg-subtle", to_hex(mix_rgb(fg_f, base_f, 0.62)));
            set_token(&mut values, &index, "--oc-fg-disabled", to_hex(mix_rgb(fg_f, base_f, 0.7)));
            let muted = get_token(&values, &index, "--oc-fg-muted");
            set_token(&mut values, &index, "--oc-icon-muted", muted);
            set_token(&mut values, &index, "--oc-scrollbar-thumb", with_alpha(&foreground_value, 0.3));
            set_token(&mut values, &index, "--oc-scrollbar-thumb-hover", with_alpha(&foreground_value, 0.46));
        }
    }

    let accent_value = get_token(&values, &index, "--oc-accent");
    set_token(&mut values, &index, "--oc-accent-neighbor",
        derive_accent_neighbor_color(&accent_value, accent_neighbor_angle));
    if let Some(accent_rgb) = parse_hex_color(&accent_value) {
        let accent_f = accent_rgb.map(f64::from);
        let surface_f = parse_hex_color(&get_token(&values, &index, "--oc-bg-surface"))
            .or(base).map(|c| c.map(f64::from)).unwrap_or(black);
        let accent_tone = readable_foreground_tone(&accent_value, theme_id);
        set_token(&mut values, &index, "--oc-bg-active",
            with_alpha(&accent_value, if uses_light_fg { 0.22 } else { 0.18 }));
        set_token(&mut values, &index, "--oc-bg-selected",
            with_alpha(&accent_value, if uses_light_fg { 0.16 } else { 0.12 }));
        set_token(&mut values, &index, "--oc-bg-accent", accent_value.clone());
        set_token(&mut values, &index, "--oc-bg-accent-hover",
            to_hex(mix_rgb(accent_f, if accent_tone == ForegroundTone::Light { black } else { white }, 0.08)));
        set_token(&mut values, &index, "--oc-bg-accent-subtle",
            with_alpha(&accent_value, if uses_light_fg { 0.12 } else { 0.1 }));
        set_token(&mut values, &index, "--oc-border-accent", accent_value.clone());
        set_token(&mut values, &index, "--oc-accent-fg", readable_foreground_color(&accent_value, theme_id));
        set_token(&mut values, &index, "--oc-accent-glow",
            with_alpha(&accent_value, if uses_light_fg { 0.28 } else { 0.35 }));
        let fg_accent = readable_accent(accent_f, surface_f);
        set_token(&mut values, &index, "--oc-fg-accent", fg_accent.clone());
        set_token(&mut values, &index, "--oc-icon-accent", fg_accent);
        set_token(&mut values, &index, "--oc-focus-ring",
            format!("0 0 0 2px {}", with_alpha(&accent_value, if uses_light_fg { 0.4 } else { 0.5 })));
    }
    values.into_iter().zip(THEME_TOKEN_KEYS.iter().copied()).map(|(v, k)| (k, v)).collect()
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TransitionSpeed {
    Half,
    #[default]
    Normal,
    Double,
    Off,
}

impl TransitionSpeed {
    pub fn as_str(self) -> &'static str {
        match self {
            TransitionSpeed::Half => "0.5x",
            TransitionSpeed::Normal => "1x",
            TransitionSpeed::Double => "2x",
            TransitionSpeed::Off => "off",
        }
    }
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "0.5x" => Some(TransitionSpeed::Half),
            "1x" => Some(TransitionSpeed::Normal),
            "2x" => Some(TransitionSpeed::Double),
            "off" => Some(TransitionSpeed::Off),
            _ => None,
        }
    }
    pub fn multiplier(self) -> f64 {
        match self {
            TransitionSpeed::Half => 0.5,
            TransitionSpeed::Normal => 1.0,
            TransitionSpeed::Double => 2.0,
            TransitionSpeed::Off => 0.0,
        }
    }
}

pub const TRANSITION_DURATION_TOKENS: [&str; 4] =
    ["--oc-duration-quick", "--oc-duration", "--oc-duration-layout", "--oc-duration-theme"];

fn parse_leading_f64(value: &str) -> Option<f64> {
    let prefix: String = value.trim().chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.' || *c == '-' || *c == 'e' || *c == 'E' || *c == '+')
        .collect();
    prefix.parse::<f64>().ok().filter(|v| v.is_finite())
}

fn num(v: f64) -> String {
    if v == v.trunc() && v.abs() < 1e15 { format!("{}", v as i64) } else { format!("{v}") }
}

/// TS setOcTransitionSpeed value computation over the four duration tokens
/// (shared registry values are the base; off yields 0ms).
pub fn scaled_duration_tokens(speed: TransitionSpeed) -> Vec<(&'static str, String)> {
    TRANSITION_DURATION_TOKENS.iter().map(|key| {
        let base = SHARED_THEME_TOKENS.iter().find(|(k, _)| k == key)
            .and_then(|(_, v)| parse_leading_f64(v)).unwrap_or(0.0);
        let ms = if speed.multiplier() == 0.0 { 0.0 } else { base / speed.multiplier() };
        (*key, format!("{}ms", num(ms)))
    }).collect()
}

/// TS setOcGlassIntensity value computation (no DOM writes): intensity rounds and
/// clamps to 0..100; non-finite input is treated as 0 (TS would propagate NaN).
/// Returns bg-glass, bg-glass-blur, bg-glass-filter in that order.
pub fn glass_intensity_tokens(value: f64) -> Vec<(&'static str, String)> {
    let intensity = if value.is_finite() { value.round().clamp(0.0, 100.0) } else { 0.0 };
    let blur = intensity * 0.24;
    let opacity = 100.0 - intensity * 0.4;
    let saturation = 100.0 + intensity * 0.4;
    vec![
        ("--oc-bg-glass", format!("color-mix(in srgb, var(--oc-bg-surface) {}%, transparent)", num(opacity))),
        ("--oc-bg-glass-blur", format!("{}px", num(blur))),
        ("--oc-bg-glass-filter", if intensity == 0.0 { "none".to_string() }
            else { format!("blur({}px) saturate({}%)", num(blur), num(saturation)) }),
    ]
}

/// TS applyTheme duration readback: Nms/Ns parse, anything else falls back to 1200.
pub fn theme_transition_duration_ms(value: &str) -> f64 {
    let v = value.trim();
    let parsed = if let Some(rest) = v.strip_suffix("ms") { parse_leading_f64(rest) }
        else if let Some(rest) = v.strip_suffix('s') { parse_leading_f64(rest).map(|n| n * 1000.0) }
        else { None };
    parsed.filter(|n| n.is_finite()).unwrap_or(1200.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn resolved(theme_id: ThemeId, overrides: &ThemeColorOverrides) -> HashMap<&'static str, String> {
        resolve_theme_tokens(theme_id, overrides, -50.0, &ThemeTypography::default()).into_iter().collect()
    }

    #[test]
    fn registry_shape_matches_baseline_counts() {
        assert_eq!(THEME_TOKEN_KEYS.len(), 186);
        assert_eq!(HashSet::from(THEME_TOKEN_KEYS).len(), 186);
        assert_eq!(SHARED_THEME_TOKENS.len(), 127);
        assert_eq!(DARK_THEME_TOKENS.len(), 59);
        assert_eq!(LIGHT_THEME_TOKENS.len(), 59);
        let shared: HashSet<&str> = SHARED_THEME_TOKENS.iter().map(|(k, _)| *k).collect();
        for specific in [DARK_THEME_TOKENS.as_slice(), LIGHT_THEME_TOKENS.as_slice()] {
            assert!(specific.iter().all(|(k, _)| !shared.contains(k)));
        }
        for theme_id in [ThemeId::Dark, ThemeId::Light] {
            assert!(THEME_TOKEN_KEYS.iter().all(|k| base_theme_token(theme_id, k).is_some()));
        }
    }

    #[test]
    fn dark_defaults_and_derived_neighbor() {
        let tokens = resolved(ThemeId::Dark, &ThemeColorOverrides::default());
        assert_eq!(tokens.len(), 186);
        assert_eq!(tokens["--oc-bg-base"], "#1e1e1e");
        assert_eq!(tokens["--oc-accent"], "#9045F9");
        assert_eq!(tokens["--oc-accent-neighbor"], "#4590F9");
        assert_eq!(tokens["--oc-accent-fg"], "#F5F2FF");
        assert_eq!(tokens["--oc-text-base"], "13px");
        assert_eq!(tokens["--oc-font-preview-size"], "52px");
    }

    #[test]
    fn light_bg_override_drives_surface_and_scrollbar() {
        let mut overrides = ThemeColorOverrides::default();
        assert!(overrides.set("--oc-bg-base", "#FFFFFF"));
        assert!(!overrides.set("--oc-accent-glow", "#000000"));
        let tokens = resolved(ThemeId::Light, &overrides);
        assert_eq!(tokens["--oc-bg-base"], "#FFFFFF");
        assert_eq!(tokens["--oc-bg-surface"], "#FFFFFF");
        assert_eq!(tokens["--oc-scrollbar-thumb"], "#1F24304D");
    }

    #[test]
    fn invalid_seed_and_unknown_theme_fall_back() {
        let mut overrides = ThemeColorOverrides::default();
        assert!(overrides.set("--oc-accent", "purple"));
        let tokens = resolved(normalize_theme_id("sepia"), &overrides);
        assert_eq!(tokens["--oc-accent"], "#9045F9");
        assert_eq!(normalize_theme_id("light"), ThemeId::Light);
        assert_eq!(ThemeId::parse("sepia"), None);
    }

    #[test]
    fn typography_clamp_and_font_stack() {
        assert_eq!(clamp_base_font_size(None), 13);
        assert_eq!(clamp_base_font_size(Some(99.0)), 19);
        assert_eq!(clamp_base_font_size(Some(4.0)), 13);
        assert_eq!(clamp_base_font_size(Some(f64::NAN)), 13);
        let typo = ThemeTypography { font_family: Some("system".into()), base_font_size: Some(18.6) };
        let tokens = resolve_theme_tokens(ThemeId::Dark, &ThemeColorOverrides::default(), -50.0, &typo);
        let map: HashMap<&str, String> = tokens.into_iter().collect();
        assert_eq!(map["--oc-text-base"], "19px");
        assert_eq!(map["--oc-text-xl"], "25px");
        assert!(map["--oc-font-sans"].contains("Segoe UI Variable Text"));
        let dq = char::from(34u8);
        let expected = format!("{dq}Fira Code{dq}, {dq}Hack{dq}, sans-serif");
        assert_eq!(resolve_font_stack(Some("Fira Code; Hack"), "sans-serif"), expected);
        assert_eq!(resolve_font_stack(None, "sans-serif"), "sans-serif");
    }

    #[test]
    fn speed_glass_and_duration_helpers() {
        let off = scaled_duration_tokens(TransitionSpeed::Off);
        assert!(off.iter().all(|(_, v)| v == "0ms"));
        let doubled = scaled_duration_tokens(TransitionSpeed::Double);
        assert_eq!(doubled[3], ("--oc-duration-theme", "600ms".to_string()));
        assert_eq!(TransitionSpeed::parse("0.5x"), Some(TransitionSpeed::Half));
        assert_eq!(TransitionSpeed::parse("3x"), None);
        let glass = glass_intensity_tokens(100.0);
        assert_eq!(glass[1], ("--oc-bg-glass-blur", "24px".to_string()));
        assert_eq!(glass[2], ("--oc-bg-glass-filter", "blur(24px) saturate(140%)".to_string()));
        assert_eq!(glass_intensity_tokens(0.0)[2].1, "none");
        assert_eq!(theme_transition_duration_ms("1200ms"), 1200.0);
        assert_eq!(theme_transition_duration_ms("1.2s"), 1200.0);
        assert_eq!(theme_transition_duration_ms("bogus"), 1200.0);
    }

    #[test]
    fn color_helpers_match_ts_formulas() {
        assert_eq!(parse_hex_color("#9045F9"), Some([144, 69, 249]));
        assert_eq!(parse_hex_color("#fff"), None);
        assert_eq!(derive_accent_neighbor_color("#9045F9", -50.0), "#4590F9");
        assert_eq!(derive_accent_neighbor_color("currentColor", -50.0), "currentColor");
        assert_eq!(with_alpha("#9045F9", 0.5), "#9045F980");
        assert_eq!(readable_foreground_color("#1e1e1e", ThemeId::Dark), "#F5F2FF");
        assert!((relative_luminance([255, 255, 255]) - 1.0).abs() < 1e-9);
        assert!((contrast_ratio([0, 0, 0], [255, 255, 255]) - 21.0).abs() < 1e-9);
    }
}
