import type { CSSProperties } from 'react'
import { ICON_STYLES, type IconStyle } from './icons'

export type Theme = 'dark' | 'light'
export type LookName = 'minimal' | 'clips' | 'wave' | 'reel'
export interface Appearance {
  look: LookName
  theme: Theme
  icons: IconStyle
}

/** Track colors, for the night and day modes. The rest of each style lives in style.css. */
export const LOOKS: Record<LookName, { label: string; dark: string[]; light: string[] }> = {
  minimal: {
    label: 'Minimal',
    dark: ['#ff9c9c', '#bda9ff', '#ffb27a', '#8fc3ff', '#86d9b8', '#f0d36b'],
    light: ['#e66a6a', '#8d72ee', '#ee8636', '#4a90e0', '#35ac7f', '#c9a21c'],
  },
  clips: {
    label: 'Clips',
    dark: ['#ff8f4a', '#cdbbff', '#a9dcc8', '#f7dc7a', '#b7c9ff', '#ffb889'],
    light: ['#ee6a1c', '#9a7df0', '#3da583', '#d1a92a', '#6d86e8', '#f08a45'],
  },
  wave: {
    label: 'Wave',
    dark: ['#e6f05a', '#8d97ff', '#b3baff', '#8d97ff', '#b3baff', '#8d97ff'],
    light: ['#8f9a00', '#2f3be8', '#5964f0', '#2f3be8', '#5964f0', '#2f3be8'],
  },
  reel: {
    label: 'Reel',
    dark: ['#f27ba2', '#b9a2e8', '#f2a65e', '#ffd466', '#e7b9d6', '#d3a5f0'],
    light: ['#d9497a', '#8a68cf', '#dd7f28', '#cf9b10', '#bb6f9f', '#7a58c4'],
  },
}

const KEY = 'melo:appearance'

export function loadAppearance(): Appearance {
  const theme: Theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (saved && Object.hasOwn(LOOKS, saved.look) && (saved.theme === 'dark' || saved.theme === 'light') && Object.hasOwn(ICON_STYLES, saved.icons)) return saved
  } catch {
    // Private browsing or damaged value: use the default.
  }
  return { look: 'minimal', theme, icons: 'solid' }
}

export function applyAppearance(appearance: Appearance) {
  document.documentElement.dataset.look = appearance.look
  document.documentElement.dataset.theme = appearance.theme
  try {
    localStorage.setItem(KEY, JSON.stringify(appearance))
  } catch {
    // Private browsing: the choice lasts until the page closes.
  }
}

export function trackColor({ look, theme }: Appearance, color: number): string {
  const colors = LOOKS[look][theme]
  return colors[color % colors.length]
}

export const withColor = (color: string) => ({ '--c': color }) as CSSProperties

const BLOCKS = (
  <>
    <g fill="var(--mark)">
      <rect x="2" y="8" width="19" height="84" rx="6" />
      <rect x="24" y="8" width="15" height="36" rx="6" />
      <rect x="61" y="8" width="15" height="36" rx="6" />
      <rect x="79" y="8" width="19" height="84" rx="6" />
    </g>
    <rect x="42" y="32" width="16" height="36" rx="6" fill="var(--mark-dot)" />
  </>
)

const MARKS: Record<LookName, React.ReactNode> = {
  minimal: BLOCKS,
  clips: BLOCKS,
  wave: (
    <path
      d="M13 80C13 38 19 20 31 20S43 62 50 62S57 20 69 20S87 38 87 80"
      fill="none" stroke="var(--mark)" strokeWidth="15" strokeLinecap="round"
    />
  ),
  reel: (
    <>
      <path
        d="M12 82V46a19 19 0 0 1 38 0V82M50 46a19 19 0 0 1 38 0V82"
        fill="none" stroke="var(--mark)" strokeWidth="13" strokeLinecap="round"
      />
      <circle cx="31" cy="47" r="6.5" fill="var(--mark-dot)" />
      <circle cx="69" cy="47" r="6.5" fill="var(--mark-dot)" />
    </>
  ),
}

export function Mark({ look }: { look: LookName }) {
  return (
    <span className="mark" data-look={look}>
      <svg viewBox="0 0 100 100" aria-hidden="true">{MARKS[look]}</svg>
    </span>
  )
}
