// Official React Bits Pro App UI design system tokens & primitives
// Derived directly from @reactbits-pro/navbar-1, prompt-input-2, data-table-1, list-1, dashboard-1, app-dialog-1, empty-state-2

export const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ");

export const EASE: [number, number, number, number] = [0.2, 0, 0, 1];
export const SPRING = { type: "spring", bounce: 0, duration: 0.35 } as const;

export const rb = {
  canvas: "bg-white dark:bg-neutral-950",
  topBar:
    "border-b border-neutral-900/8 bg-white/95 backdrop-blur-md dark:border-neutral-100/8 dark:bg-neutral-900/95",
  ruleBottom: "border-b border-neutral-900/8 dark:border-neutral-100/8",
  ruleTop: "border-t border-neutral-900/8 dark:border-neutral-100/8",
  rowsRuled: "divide-y divide-neutral-900/8 dark:divide-neutral-100/8",

  text1: "text-neutral-900 dark:text-neutral-100",
  text2: "text-neutral-900/80 dark:text-neutral-100/80",
  text3: "text-neutral-900/66 dark:text-neutral-100/66",

  typeHeadingSm: "text-[18px]/[22px] font-[450] tracking-[-0.015em]",
  typeHeadingXs: "text-[15px]/[20px] font-[450] tracking-[-0.015em]",
  typeBody: "text-[14px]/[20px] font-normal",
  typeBodySm: "text-[13px]/[18px] font-normal",
  typeLabel: "text-[13px]/[16px] font-[450]",
  typeLabelSm: "text-[12px]/[16px] font-[450] tabular-nums",
  typeCaption: "text-[12px]/[16px] font-normal tabular-nums",

  transition:
    "transition-[color,background-color,border-color,box-shadow,outline-color,opacity,scale] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] active:duration-[60ms]",

  panel:
    "relative flex min-w-0 flex-col overflow-hidden rounded-[var(--rb-r-lg,10px)] border border-neutral-900/10 dark:border-neutral-100/14 bg-neutral-50 text-neutral-900 dark:text-neutral-100 dark:bg-neutral-900",
  panelOpen:
    "relative flex min-w-0 flex-col overflow-visible rounded-[var(--rb-r-lg,10px)] border border-neutral-900/10 dark:border-neutral-100/14 bg-neutral-50 text-neutral-900 dark:text-neutral-100 dark:bg-neutral-900",
  panelHead:
    "flex min-h-10 min-w-0 shrink-0 items-center justify-between gap-2 px-4 py-1.5",
  panelBody:
    "mx-1 mb-1 flex min-w-0 flex-col overflow-hidden rounded-[var(--rb-r-sm,6px)] border border-neutral-900/8 bg-white [&:has(+*)]:mb-0 dark:border-neutral-100/8 dark:bg-neutral-950",
  panelBodyOpen:
    "mx-1 mb-1 flex min-w-0 flex-col overflow-visible rounded-[var(--rb-r-sm,6px)] border border-neutral-900/8 bg-white [&:has(+*)]:mb-0 dark:border-neutral-100/8 dark:bg-neutral-950",
  frame:
    "relative flex min-w-0 flex-col overflow-hidden rounded-[var(--rb-r-lg,10px)] border border-neutral-900/10 dark:border-neutral-100/14 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100",
  frameTitle:
    "min-w-0 truncate text-[14px]/[16px] font-[450] text-neutral-900 dark:text-neutral-100",

  primaryButton:
    "relative inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap select-none transition-[color,background-color,border-color,box-shadow,outline-color,scale,filter] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] active:duration-[60ms] motion-reduce:active:scale-100 disabled:cursor-not-allowed aria-busy:cursor-progress focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rb-accent,oklch(20.5%_0_0))] dark:focus-visible:outline-[var(--rb-accent,oklch(100%_0_0))] bg-[linear-gradient(180deg,color-mix(in_oklab,var(--rb-accent,oklch(20.5%_0_0))_84%,white),color-mix(in_oklab,var(--rb-accent,oklch(20.5%_0_0))_94%,black))] text-[var(--rb-accent-fg,oklch(100%_0_0))] shadow-[inset_0_2px_0_-1px_rgb(255_255_255/0.2),inset_0_-2px_0_-1px_rgb(0_0_0/0.3),inset_0_0_0_1px_color-mix(in_oklab,var(--rb-accent,oklch(20.5%_0_0))_88%,black),0_1px_1px_rgb(0_0_0/0.22),0_2px_5px_-2px_rgb(0_0_0/0.3)] hover:not-disabled:brightness-110 active:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--rb-accent,oklch(20.5%_0_0))_88%,black),inset_0_1px_2px_rgb(0_0_0/0.42)] disabled:opacity-40 disabled:shadow-none dark:bg-[linear-gradient(180deg,color-mix(in_oklab,var(--rb-accent,oklch(100%_0_0))_84%,white),color-mix(in_oklab,var(--rb-accent,oklch(100%_0_0))_94%,black))] dark:text-[var(--rb-accent-fg,oklch(20.5%_0_0))] dark:shadow-[inset_0_2px_0_-1px_rgb(255_255_255/0.2),inset_0_-2px_0_-1px_rgb(0_0_0/0.3),inset_0_0_0_1px_color-mix(in_oklab,var(--rb-accent,oklch(100%_0_0))_88%,black),0_1px_1px_rgb(0_0_0/0.66),0_2px_5px_-2px_rgb(0_0_0/0.9)] dark:active:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--rb-accent,oklch(100%_0_0))_88%,black),inset_0_1px_2px_rgb(0_0_0/0.42)] dark:disabled:shadow-none",
  secondaryButton:
    "relative inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap select-none transition-[color,background-color,border-color,box-shadow,outline-color,scale,filter] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] active:duration-[60ms] motion-reduce:active:scale-100 disabled:cursor-not-allowed aria-busy:cursor-progress focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rb-accent,oklch(20.5%_0_0))] dark:focus-visible:outline-[var(--rb-accent,oklch(100%_0_0))] border border-neutral-900/12 bg-white text-neutral-900 shadow-[0_1px_2px_-1px_rgb(0_0_0/0.12)] hover:not-disabled:border-neutral-900/32 hover:not-disabled:bg-linear-to-b hover:not-disabled:from-neutral-900/3 hover:not-disabled:to-neutral-900/3 active:shadow-[inset_0_1px_2px_rgb(0_0_0/0.12)] disabled:border-neutral-900/8 disabled:text-neutral-900/40 disabled:shadow-none dark:border-neutral-100/14 dark:bg-neutral-900 dark:text-neutral-100 dark:shadow-[0_1px_2px_-1px_rgb(0_0_0/0.36)] dark:hover:not-disabled:border-neutral-100/32 dark:hover:not-disabled:from-neutral-100/3 dark:hover:not-disabled:to-neutral-100/3 dark:active:shadow-[inset_0_1px_2px_rgb(0_0_0/0.4)] dark:disabled:border-neutral-100/8 dark:disabled:text-neutral-100/40",
  ghostButton:
    "relative inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap select-none transition-[color,background-color,border-color,box-shadow,outline-color,scale,filter] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] active:duration-[60ms] motion-reduce:active:scale-100 disabled:cursor-not-allowed aria-busy:cursor-progress focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rb-accent,oklch(20.5%_0_0))] dark:focus-visible:outline-[var(--rb-accent,oklch(100%_0_0))] bg-transparent text-neutral-900 hover:not-disabled:bg-neutral-900/5 active:bg-neutral-900/8 aria-pressed:bg-neutral-900/9 disabled:text-neutral-900/40 dark:text-neutral-100 dark:hover:not-disabled:bg-neutral-100/5 dark:active:bg-neutral-100/8 dark:aria-pressed:bg-neutral-100/9 dark:disabled:text-neutral-100/40",

  buttonXs: "h-6 gap-1 rounded-[var(--rb-r-xs,4px)] px-2 text-[12px]/[16px] font-[450]",
  buttonSm: "h-7 gap-1.5 rounded-[var(--rb-r-sm,6px)] px-2.5 text-[13px]/[16px] font-[450]",
  buttonMd: "h-8 gap-2 rounded-[var(--rb-r-sm,6px)] px-3.5 text-[13px]/[16px] font-[450]",
  iconButtonSm: "size-7 rounded-[var(--rb-r-sm,6px)]",
  iconButtonMd: "size-8 rounded-[var(--rb-r-sm,6px)]",

  inputBox:
    "relative flex w-full min-w-0 cursor-text items-center rounded-[var(--rb-r-sm,6px)] border border-neutral-900/12 bg-white text-[13px]/[16px] font-[450] text-neutral-900 shadow-[0_1px_2px_-1px_rgb(0_0_0/0.12)] transition-[border-color,box-shadow,background-color] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] hover:not-focus-within:not-has-[[aria-invalid=true]]:not-has-[input:disabled]:border-neutral-900/32 focus-within:border-[var(--rb-accent,oklch(20.5%_0_0))] focus-within:ring-3 focus-within:ring-neutral-900/8 dark:border-neutral-100/14 dark:bg-neutral-900 dark:text-neutral-100 dark:shadow-[0_1px_2px_-1px_rgb(0_0_0/0.36)] dark:hover:not-focus-within:not-has-[[aria-invalid=true]]:not-has-[input:disabled]:border-neutral-100/32 dark:focus-within:border-[var(--rb-accent,oklch(100%_0_0))] dark:focus-within:ring-neutral-100/8",
  fieldSm: "h-7",
  fieldMd: "h-8",
  fieldLg: "h-9",
  inputControl:
    "h-full w-full min-w-0 flex-1 bg-transparent px-2.5 outline-none [[data-affix]+&]:ps-1.5 [&:has(+[data-affix])]:pe-1.5 placeholder:text-neutral-900/45 disabled:cursor-not-allowed dark:placeholder:text-neutral-100/45 dark:[color-scheme:dark]",
  inputAffix:
    "flex shrink-0 items-center gap-1.5 text-[13px]/[16px] text-neutral-900/55 dark:text-neutral-100/55 select-none first:ps-2.5 last:pe-2.5 has-[button]:first:ps-1 has-[button]:last:pe-1",

  selectTrigger:
    "inline-flex h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[var(--rb-r-sm,6px)] border border-neutral-900/12 bg-white px-2.5 text-left text-[13px]/[16px] font-[450] whitespace-nowrap text-neutral-900 shadow-[0_1px_2px_-1px_rgb(0_0_0/0.12)] outline-none select-none transition-[border-color,box-shadow] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] hover:not-disabled:border-neutral-900/32 focus-visible:border-[var(--rb-accent,oklch(20.5%_0_0))] focus-visible:ring-3 focus-visible:ring-neutral-900/8 aria-expanded:border-[var(--rb-accent,oklch(20.5%_0_0))] aria-expanded:ring-3 aria-expanded:ring-neutral-900/8 dark:border-neutral-100/14 dark:bg-neutral-900 dark:text-neutral-100 dark:shadow-[0_1px_2px_-1px_rgb(0_0_0/0.36)] dark:hover:not-disabled:border-neutral-100/32 dark:focus-visible:border-[var(--rb-accent,oklch(100%_0_0))] dark:focus-visible:ring-neutral-100/8 dark:aria-expanded:border-[var(--rb-accent,oklch(100%_0_0))] dark:aria-expanded:ring-neutral-100/8",

  segmentedTrack:
    "inline-flex w-fit max-w-full items-stretch gap-0.5 rounded-[var(--rb-r-sm,6px)] bg-neutral-900/6 p-0.5 dark:bg-neutral-100/6",
  segment:
    "relative inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap [&_svg]:shrink-0 rounded-[var(--rb-r-xs,4px)] px-2.5 text-[12px]/[16px] font-[450] text-neutral-900/75 select-none transition-[background-color,color,outline-color] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] hover:not-aria-checked:bg-neutral-900/5 hover:not-aria-checked:text-neutral-900 aria-checked:bg-white aria-checked:text-neutral-900 aria-checked:shadow-[0_1px_2px_rgb(0_0_0/0.1)] dark:text-neutral-100/75 dark:hover:not-aria-checked:bg-neutral-100/5 dark:hover:not-aria-checked:text-neutral-100 dark:aria-checked:bg-neutral-800 dark:aria-checked:text-neutral-100 dark:aria-checked:shadow-[0_0_0_1px_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.3)]",

  lineTab:
    "relative inline-flex min-h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--rb-r-sm,6px)] px-2.5 text-[13px]/[16px] font-[450] whitespace-nowrap text-neutral-900/70 select-none transition-[color] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] hover:text-neutral-900 aria-selected:text-neutral-900 dark:text-neutral-100/70 dark:hover:text-neutral-100 dark:aria-selected:text-neutral-100",

  badge:
    "inline-flex h-5 min-w-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-[var(--rb-r-xs,4px)] px-1.5 text-[11px]/[14px] font-[450] tabular-nums",
  badgeNeutral:
    "bg-neutral-900/8 dark:bg-neutral-100/10 text-neutral-900 dark:text-neutral-100",
  badgeOk:
    "bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/18 dark:text-emerald-300",
  badgeWarn:
    "bg-amber-500/14 text-amber-800 dark:bg-amber-500/18 dark:text-amber-300",
  badgeFail:
    "bg-rose-500/12 text-rose-700 dark:bg-rose-500/18 dark:text-rose-300",

  chip:
    "relative inline-flex h-7 max-w-full min-w-0 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[var(--rb-r-sm,6px)] border border-neutral-900/12 dark:border-neutral-100/14 bg-white dark:bg-neutral-900 px-2.5 text-[12px]/[16px] font-[450] text-neutral-900 dark:text-neutral-100 select-none shadow-[0_1px_2px_-1px_rgb(0_0_0/0.12)] dark:shadow-[0_1px_2px_-1px_rgb(0_0_0/0.36)] transition-[background-color,border-color,color,scale] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] active:scale-[0.98] hover:not-disabled:border-neutral-900/32 aria-pressed:border-neutral-900/32 aria-pressed:bg-neutral-900/8 dark:hover:not-disabled:border-neutral-100/32 dark:aria-pressed:border-neutral-100/32 dark:aria-pressed:bg-neutral-100/14",

  menuPopup:
    "min-w-48 max-w-[min(480px,calc(100vw-2rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[var(--rb-r-lg,10px)] border border-neutral-900/10 dark:border-neutral-100/14 bg-white dark:bg-neutral-900 p-1 text-neutral-900 dark:text-neutral-100 outline-none shadow-[0_12px_24px_-12px_rgb(0_0_0/0.2)] dark:shadow-[0_12px_24px_-12px_rgb(0_0_0/0.6)]",
  menuItem:
    "relative flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-[var(--rb-r-sm,6px)] px-2 py-1.5 text-left text-[13px]/[16px] font-[450] text-neutral-900 outline-none select-none hover:bg-neutral-900/5 data-[highlighted=true]:bg-neutral-900/5 aria-selected:bg-neutral-900/9 dark:text-neutral-100 dark:hover:bg-neutral-100/5 dark:data-[highlighted=true]:bg-neutral-100/5 dark:aria-selected:bg-neutral-100/9",

  statGroup:
    "@container rounded-[var(--rb-r-lg,10px)] border border-neutral-900/10 dark:border-neutral-100/14 bg-white dark:bg-neutral-900",
  statGrid:
    "grid grid-cols-2 overflow-hidden *:-mt-px *:-ml-px *:border-t *:border-l *:border-neutral-900/8 @md:grid-flow-col @md:grid-cols-none @md:auto-cols-fr dark:*:border-neutral-100/8",
  statCell: "flex min-w-0 flex-col gap-1.5 px-3.5 py-2.5",
  statLabel: "text-[12px]/[16px] font-[450] text-neutral-900/70 dark:text-neutral-100/70",
  statValue:
    "flex min-w-0 flex-wrap items-baseline gap-x-1 text-[22px]/[26px] font-[450] tabular-nums text-neutral-900 dark:text-neutral-100",

  table: "w-full border-separate border-spacing-0 text-left text-[13px]/[18px]",
  tableHead:
    "h-8 border-b border-neutral-900/8 px-3 text-left align-middle text-[11px]/[16px] font-medium uppercase tracking-wider tabular-nums whitespace-nowrap text-neutral-900/60 dark:text-neutral-100/60 first:ps-4 last:pe-4 dark:border-neutral-100/8",
  tableRow:
    "group cursor-pointer transition-[background-color] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] hover:not-aria-selected:bg-neutral-900/4 aria-selected:bg-neutral-900/8 dark:hover:not-aria-selected:bg-neutral-100/4 dark:aria-selected:bg-neutral-100/8",
  tableCell:
    "h-10 border-b border-neutral-900/8 px-3 align-middle whitespace-nowrap text-neutral-900 dark:text-neutral-100 group-last:border-b-0 first:ps-4 last:pe-4 dark:border-neutral-100/8",
  sortButton:
    "-mx-1.5 inline-flex h-6 min-w-0 cursor-pointer items-center gap-1 rounded-[var(--rb-r-sm,6px)] px-1.5 hover:bg-neutral-900/5 hover:text-neutral-900 data-sorted:text-neutral-900 dark:hover:bg-neutral-100/5 dark:hover:text-neutral-100 dark:data-sorted:text-neutral-100",

  itemRow:
    "relative flex min-h-10 w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-left text-neutral-900 dark:text-neutral-100 transition-[background-color] duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)]",
  disclosureCaret:
    "shrink-0 text-neutral-900/66 dark:text-neutral-100/66 transition-transform duration-[120ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none group-aria-expanded:rotate-90",

  backdrop: "bg-neutral-900/25 dark:bg-neutral-950/65 backdrop-blur-[2px]",
  dialogShell:
    "flex max-h-[calc(100%-3rem)] flex-col overflow-hidden rounded-[var(--rb-r-lg,10px)] border border-neutral-900/10 dark:border-neutral-100/14 bg-neutral-50 text-neutral-900 dark:text-neutral-100 outline-none shadow-[0_12px_24px_-12px_rgb(0_0_0/0.2)] dark:shadow-[0_12px_24px_-12px_rgb(0_0_0/0.6)] dark:bg-neutral-900",
  dialogCard:
    "mx-1 mt-1 flex min-h-0 flex-1 flex-col overflow-y-auto rounded-[var(--rb-r-sm,6px)] border border-neutral-900/8 bg-white [&:last-child]:mb-1 dark:border-neutral-100/8 dark:bg-neutral-950",
  dialogFoot:
    "flex min-h-11 flex-wrap items-center justify-end gap-2 px-4 py-2 pe-2",
};
