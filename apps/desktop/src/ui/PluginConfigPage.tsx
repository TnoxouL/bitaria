import type { ReactNode } from "react";
import { ArrowLeft, RotateCcw, SlidersHorizontal } from "lucide-react";
import { CustomSelect, CustomToggle } from "../components/UiControls";
import type { PluginSettingField } from "../plugins/sdk";

interface PluginConfigPageProps {
  pluginId: string;
  name: string;
  author: string;
  version: string;
  description: string;
  kindLabel: string;
  schema: PluginSettingField[];
  customPanel?: ReactNode;
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  onReset: () => void;
  onBack: () => void;
}

export function PluginConfigPage({
  pluginId,
  name,
  author,
  version,
  description,
  kindLabel,
  schema,
  customPanel,
  values,
  onChange,
  onReset,
  onBack,
}: PluginConfigPageProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className={
            "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 py-1.5 " +
            "text-xs font-medium text-zinc-200 hover:bg-white/[0.14]"
          }
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回插件与商店</span>
        </button>

        <button
          type="button"
          onClick={onReset}
          className={
            "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-1.5 " +
            "text-xs text-zinc-300 hover:bg-white/[0.14]"
          }
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>恢复默认配置</span>
        </button>
      </div>

      <section className="squircle-card surface-card space-y-2 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-sky-400" />
          <h3 className="text-base font-semibold text-zinc-100">{name}</h3>
          <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-medium text-sky-400">
            {kindLabel}
          </span>
        </div>
        <div className="font-mono text-[11px] text-zinc-500">
          {pluginId} · {author} · v{version}
        </div>
        <p className="text-xs leading-relaxed text-zinc-400">{description}</p>
      </section>

      {customPanel}

      {(schema.length > 0 || !customPanel) && (
        <section className="squircle-card surface-card space-y-3 p-5">
          <div className="text-xs font-semibold text-zinc-200">插件配置项（由宿主统一托管保存）</div>
          {schema.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">该插件暂无可配置项</div>
          ) : (
          <div className="space-y-3">
            {schema.map((field) => {
              const rawVal = values[field.key] ?? field.defaultValue;
              if (field.kind === "toggle") {
                return (
                  <div
                    key={field.key}
                    className={
                      "flex items-center justify-between gap-4 rounded-xl " +
                      "border border-white/[0.07] bg-white/[0.03] px-4 py-3"
                    }
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100">{field.label}</div>
                      {field.description && (
                        <div className="mt-0.5 text-[11px] text-zinc-400">{field.description}</div>
                      )}
                    </div>
                    <CustomToggle checked={Boolean(rawVal)} onChange={(next) => onChange(field.key, next)} />
                  </div>
                );
              }

              if (field.kind === "select") {
                return (
                  <div
                    key={field.key}
                    className={
                      "flex flex-wrap items-center justify-between gap-4 rounded-xl " +
                      "border border-white/[0.07] bg-white/[0.03] px-4 py-3"
                    }
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-100">{field.label}</div>
                      {field.description && (
                        <div className="mt-0.5 text-[11px] text-zinc-400">{field.description}</div>
                      )}
                    </div>
                    <CustomSelect
                      value={String(rawVal)}
                      options={field.options ?? []}
                      onChange={(next) => onChange(field.key, next)}
                    />
                  </div>
                );
              }

              return (
                <div
                  key={field.key}
                  className="space-y-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-4 py-3"
                >
                  <div>
                    <div className="text-xs font-medium text-zinc-100">{field.label}</div>
                    {field.description && (
                      <div className="mt-0.5 text-[11px] text-zinc-400">{field.description}</div>
                    )}
                  </div>
                  <input
                    type={field.kind === "number" ? "number" : "text"}
                    value={String(rawVal)}
                    placeholder={field.placeholder}
                    onChange={(e) =>
                      onChange(
                        field.key,
                        field.kind === "number" ? Number(e.target.value) : e.target.value,
                      )
                    }
                    className={
                      "w-full rounded-full bg-white/[0.06] px-4 py-2 text-xs text-zinc-100 " +
                      "placeholder-zinc-500 ring-1 ring-white/[0.1] outline-none focus:ring-sky-500/50"
                    }
                  />
                </div>
              );
            })}
          </div>
          )}
        </section>
      )}
    </div>
  );
}
