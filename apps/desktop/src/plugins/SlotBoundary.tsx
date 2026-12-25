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
  dismissed: boolean;
}

export class SlotBoundary extends Component<SlotBoundaryProps, SlotBoundaryState> {
  constructor(props: SlotBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: "", dismissed: false };
  }

  static getDerivedStateFromError(error: Error): SlotBoundaryState {
    return { hasError: true, errorMessage: error.message || "未知渲染异常", dismissed: false };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    this.props.onPluginError?.(this.props.pluginId, error.message || "未知渲染异常");
  }

  componentDidUpdate(prevProps: SlotBoundaryProps): void {
    if (prevProps.pluginId !== this.props.pluginId && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: "", dismissed: false });
    }
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <>
          {this.props.fallback}
          {!this.state.dismissed && (
            <div
              className={
                "fixed bottom-5 left-1/2 z-[90] flex max-w-xl -translate-x-1/2 items-center " +
                "gap-3 rounded-xl border border-amber-500/35 bg-zinc-950/92 px-4 py-2.5 " +
                "text-xs text-amber-200 shadow-2xl backdrop-blur-xl"
              }
            >
              <span className="truncate">
                插槽插件 {this.props.pluginId}（{this.props.slotName}）异常，已回退默认视图：
                {this.state.errorMessage}
              </span>
              <button
                type="button"
                onClick={() => this.setState({ dismissed: true })}
                className="shrink-0 rounded px-1.5 py-0.5 text-amber-300/80 hover:bg-white/10"
              >
                ×
              </button>
            </div>
          )}
        </>
      );
    }
    return this.props.children;
  }
}
