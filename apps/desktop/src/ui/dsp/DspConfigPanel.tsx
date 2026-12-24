import { DspWorkbenchView } from "./DspWorkbenchView";

interface DspConfigPanelProps {
  onNotice?: (message: string) => void;
}

export function DspConfigPanel({ onNotice }: DspConfigPanelProps) {
  return <DspWorkbenchView onNotice={onNotice} />;
}
