import type { SlotComponentProps } from "../plugins/sdk";

export function BuiltinVinylSplitShell({ shell }: SlotComponentProps) {
  if (!shell) return null;
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--ba-bg-base)] text-[var(--ba-text-primary)]">
      {shell.topBar}
      <div className="relative flex min-h-0 flex-1 gap-3 overflow-hidden p-3">
        <div className="squircle-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--ba-bg-elevated)]">
          {shell.mainContent}
        </div>
        {shell.rightStage}
      </div>
    </div>
  );
}
