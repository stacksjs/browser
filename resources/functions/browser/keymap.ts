/**
 * Arc's keyboard, as menus. Each command's id arrives through
 * `craft.desktop.onCommand`; the menu bar shows its shortcut, so the keys are
 * discoverable the Mac way.
 */

export interface MenuItem { id?: string, label?: string, shortcut?: string, separator?: boolean, disabled?: boolean }
export interface Menu { label: string, items: MenuItem[] }

export type Command =
  | 'new-tab' | 'new-window' | 'new-private-window' | 'little-arc' | 'reopen-closed' | 'close-tab' | 'open-location'
  | 'copy-url' | 'print' | 'save-pdf' | 'pin-tab' | 'duplicate-tab' | 'mute-tab' | 'mute-others' | 'split-view' | 'swap-split'
  | 'toggle-sidebar' | 'ask-ai' | 'ask-buddy-selection' | 'space-notes' | 'filter-tabs' | 'reader-mode' | 'find' | 'find-next' | 'find-previous'
  | 'reload' | 'hard-reload' | 'back' | 'forward' | 'zoom-in' | 'zoom-out' | 'zoom-reset'
  | 'next-tab' | 'previous-tab' | 'next-space' | 'previous-space' | 'new-space' | 'library' | 'downloads'
  | 'tidy-today' | 'clear-today' | 'view-source' | 'shortcuts' | `space-${number}` | `favorite-${number}`

export interface ShortcutGroup { title: string, items: Array<{ keys: string, label: string }> }

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Navigation & Command Bar',
    items: [
      { keys: '⌘T', label: 'New Tab / Command Bar (!bangs, math, search)' },
      { keys: '⌘L', label: 'Focus Address Bar' },
      { keys: '⌘[ / ⌘]', label: 'Back / Forward' },
      { keys: '⌘R / ⌘⇧R', label: 'Reload / Hard Reload' },
      { keys: '⇧Click', label: 'Open Link in Peek Preview' },
      { keys: '⌥Click', label: 'Download Link Target' },
    ],
  },
  {
    title: 'Buddy & Space Notes',
    items: [
      { keys: '⌘E', label: 'Ask Buddy (Page Chat, /skills, @tabs)' },
      { keys: '⌘⇧E', label: 'Toggle Space Notes' },
      { keys: '⌘⌥R', label: 'Toggle Reader Mode' },
    ],
  },
  {
    title: 'Tabs & Split View',
    items: [
      { keys: '⌘D / ⌘⇧D', label: 'Pin Tab / Duplicate Tab' },
      { keys: '⌘W / ⌘⇧T', label: 'Close Tab / Reopen Closed Tab' },
      { keys: '⌘⇧= / ⌘⌥S', label: 'Add Split View / Swap Split Panes' },
      { keys: '⌘⌥M', label: 'Mute or Unmute Tab' },
      { keys: '⌘⌥T / ⌘⇧K', label: 'Tidy Today Tabs / Clear Today' },
      { keys: '⌘⇧F', label: 'Filter Sidebar Tabs' },
    ],
  },
  {
    title: 'Spaces, Library & Window',
    items: [
      { keys: '⌘S', label: 'Toggle Sidebar' },
      { keys: '⌃1–9 / ⌘1–9', label: 'Switch Space / Open Favorite' },
      { keys: '⌘⌥← / →', label: 'Previous / Next Space' },
      { keys: '⌘⇧L / ⌘⇧J', label: 'Open Library / Downloads' },
      { keys: '⌘⇧C / ⌘⇧P', label: 'Copy URL / Save Page as PDF' },
      { keys: '⌘/', label: 'Keyboard Shortcuts' },
    ],
  },
]

const SEP: MenuItem = { separator: true }
const numbered = (prefix: 'space' | 'favorite', label: string, modifier: string): MenuItem[] =>
  Array.from({ length: 9 }, (_, index) => ({ id: `${prefix}-${index + 1}`, label: `${label} ${index + 1}`, shortcut: `${modifier}+${index + 1}` }))

/** File, Edit's find, View, Tabs and Spaces, between the app menu and Window. */
export function browserMenus(): Menu[] {
  return [
    { label: 'File', items: [
      { id: 'new-tab', label: 'New Tab', shortcut: 'cmd+t' },
      { id: 'new-window', label: 'New Window', shortcut: 'cmd+n' },
      { id: 'new-private-window', label: 'New Private Window', shortcut: 'cmd+shift+n' },
      { id: 'little-arc', label: 'New Little Window', shortcut: 'cmd+alt+n' },
      SEP,
      { id: 'open-location', label: 'Open Location…', shortcut: 'cmd+l' },
      { id: 'reopen-closed', label: 'Reopen Closed Tab', shortcut: 'cmd+shift+t' },
      { id: 'close-tab', label: 'Close Tab', shortcut: 'cmd+w' },
      SEP,
      { id: 'copy-url', label: 'Copy URL', shortcut: 'cmd+shift+c' },
      { id: 'save-pdf', label: 'Save Page as PDF', shortcut: 'cmd+shift+p' },
      { id: 'print', label: 'Print…', shortcut: 'cmd+p' },
    ] },
    { label: 'Find', items: [
      { id: 'find', label: 'Find…', shortcut: 'cmd+f' },
      { id: 'find-next', label: 'Find Next', shortcut: 'cmd+g' },
      { id: 'find-previous', label: 'Find Previous', shortcut: 'cmd+shift+g' },
    ] },
    { label: 'View', items: [
      { id: 'toggle-sidebar', label: 'Toggle Sidebar', shortcut: 'cmd+s' },
      { id: 'ask-ai', label: 'Ask Buddy…', shortcut: 'cmd+e' },
      { id: 'ask-buddy-selection', label: 'Ask Buddy About Selection' },
      { id: 'space-notes', label: 'Space Notes', shortcut: 'cmd+shift+e' },
      { id: 'filter-tabs', label: 'Filter Sidebar Tabs', shortcut: 'cmd+shift+f' },
      { id: 'reader-mode', label: 'Toggle Reader Mode', shortcut: 'cmd+alt+r' },
      { id: 'split-view', label: 'Add Split View', shortcut: 'cmd+shift+=' },
      { id: 'swap-split', label: 'Swap Split Panes', shortcut: 'cmd+alt+s' },
      SEP,
      { id: 'reload', label: 'Reload Page', shortcut: 'cmd+r' },
      { id: 'hard-reload', label: 'Reload Ignoring Cache', shortcut: 'cmd+shift+r' },
      SEP,
      { id: 'zoom-in', label: 'Zoom In', shortcut: 'cmd+=' },
      { id: 'zoom-out', label: 'Zoom Out', shortcut: 'cmd+-' },
      { id: 'zoom-reset', label: 'Actual Size', shortcut: 'cmd+0' },
      SEP,
      // Pages are inspectable: Inspect Element is on every page's own right-click menu.
      { id: 'view-source', label: 'View Source', shortcut: 'cmd+alt+u' },
      { id: 'shortcuts', label: 'Keyboard Shortcuts', shortcut: 'cmd+/' },
    ] },
    { label: 'Tabs', items: [
      { id: 'back', label: 'Back', shortcut: 'cmd+[' },
      { id: 'forward', label: 'Forward', shortcut: 'cmd+]' },
      SEP,
      { id: 'pin-tab', label: 'Pin Tab', shortcut: 'cmd+d' },
      { id: 'duplicate-tab', label: 'Duplicate Tab', shortcut: 'cmd+shift+d' },
      { id: 'mute-tab', label: 'Mute / Unmute Tab', shortcut: 'cmd+alt+m' },
      { id: 'mute-others', label: 'Mute Other Tabs' },
      { id: 'next-tab', label: 'Next Tab', shortcut: 'ctrl+tab' },
      { id: 'previous-tab', label: 'Previous Tab', shortcut: 'ctrl+shift+tab' },
      SEP,
      ...numbered('favorite', 'Favorite', 'cmd'),
      SEP,
      { id: 'tidy-today', label: 'Tidy Today Tabs', shortcut: 'cmd+alt+t' },
      { id: 'clear-today', label: 'Clear Today', shortcut: 'cmd+shift+k' },
    ] },
    { label: 'Spaces', items: [
      { id: 'next-space', label: 'Next Space', shortcut: 'cmd+alt+right' },
      { id: 'previous-space', label: 'Previous Space', shortcut: 'cmd+alt+left' },
      { id: 'new-space', label: 'New Space…' },
      SEP,
      ...numbered('space', 'Space', 'ctrl'),
      SEP,
      { id: 'library', label: 'Library', shortcut: 'cmd+shift+l' },
      { id: 'downloads', label: 'Downloads', shortcut: 'cmd+shift+j' },
    ] },
  ]
}

/** Every command id the menus can send, to check a handler table covers them all. */
export function commandIds(menus: Menu[] = browserMenus()): string[] {
  return menus.flatMap(menu => menu.items.flatMap(item => (item.id ? [item.id] : [])))
}
