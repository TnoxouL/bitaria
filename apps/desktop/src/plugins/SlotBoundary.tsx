import { Component, type ErrorInfo, type ReactNode } from "react";

interface SlotBoundaryProps {
  pluginId: string;
  slotName: string;
  fallback: ReactNode;
  children: ReactNode;
  onPluginError?: (pluginId: string, message: string) => void;
}

interface SlotBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class SlotBoundary extends Component<SlotBoundaryProps, SlotBoundaryState> {
  constructor(props: SlotBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): SlotBoundaryState {
    return { hasError: true, errorMessage: error.message || "未知渲染异常" };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    this.props.onPluginError?.(this.props.pluginId, error.message || "未知渲染异常");
  }

  componentDidUpdate(prevProps: SlotBoundaryProps): void {
    if (prevProps.pluginId !== this.props.pluginId && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: "" });
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <>
          {this.props.fallback}
          <div
            className={
              "fixed right-4 top-16 z-50 rounded-xl border border-amber-500/40 " +
              "bg-zinc-950/95 px-3.5 py-2 text-xs text-amber-200 shadow-xl backdrop-blur-xl"
            }
          >
            插槽插件 {this.props.pluginId}（{this.props.slotName}）异常，已自动回退官方默认视图：
            {this.state.errorMessage}
          </div>
        </>
      );
    }
    return this.props.children;
  }
}
