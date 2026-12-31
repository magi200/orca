/** A bar at the left edge of the open row, drawn over it so nothing moves. It animates in only: the row left behind
 *  clears at once, so two rows never look open (#49241). */
export const BOT_CURRENT_ROW_CLASS_NAME =
  "relative before:pointer-events-none before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:scale-y-0 before:rounded-r-full before:bg-worktree-sidebar-foreground before:opacity-0 before:content-[''] motion-safe:data-bot-current-row:transition-[background-color,opacity] motion-safe:data-bot-current-row:duration-200 data-bot-current-row:before:scale-y-100 data-bot-current-row:before:opacity-100 motion-safe:data-bot-current-row:before:transition-[scale,opacity] motion-safe:data-bot-current-row:before:duration-200"
