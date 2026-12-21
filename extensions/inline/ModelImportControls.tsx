"use client";

import { useEffect, useState } from "react";
import { ConfigButton, ConfigField } from "@/components/SettingsUi";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import {
  IMPORT_CONTEXT_KEY,
  parseImportContextWindow,
  type ImportableModel,
  type ModelImportStatus,
} from "@/extensions/lib/model-import";

interface ProviderLike {
  [IMPORT_CONTEXT_KEY]?: number | string;
  models?: ImportableModel[];
}

interface ModelImportControlsProps<P extends ProviderLike> {
  provider: P;
  importStatus: ModelImportStatus | null;
  onChange: (next: P) => void;
}

/**
 * Self-contained ProviderDetail field for setting a provider's default context
 * window on imported models, applying it to all rows, and displaying batch
 * catalog auto-fill progress.
 */
export function ModelImportControls<P extends ProviderLike>({
  provider,
  importStatus,
  onChange,
}: ModelImportControlsProps<P>) {
  const { td } = useDesktopI18n();
  const [appliedCount, setAppliedCount] = useState(0);

  useEffect(() => {
    if (!appliedCount) return;
    const timer = window.setTimeout(() => setAppliedCount(0), 2000);
    return () => window.clearTimeout(timer);
  }, [appliedCount]);

  const rawValue = provider[IMPORT_CONTEXT_KEY];
  const parsed = parseImportContextWindow(rawValue);
  const invalid = rawValue !== undefined && parsed === undefined;
  const modelCount = provider.models?.length ?? 0;

  return (
    <ConfigField label={td("models.importContext")}>
      <div className="desktop-model-import-row">
        <input
          inputMode="numeric"
          aria-label={td("models.importContext")}
          aria-invalid={invalid}
          className="desktop-model-import-input"
          placeholder={td("models.importContextPlaceholder")}
          value={rawValue ?? ""}
          onChange={(e) => {
            setAppliedCount(0);
            const trimmed = e.target.value.trim();
            const next = { ...provider };
            if (!trimmed) {
              delete next[IMPORT_CONTEXT_KEY];
            } else {
              const numeric = parseImportContextWindow(trimmed);
              next[IMPORT_CONTEXT_KEY] = numeric !== undefined && String(numeric) === trimmed ? numeric : trimmed;
            }
            onChange(next);
          }}
        />
        <ConfigButton
          size="small"
          disabled={!parsed || invalid || !modelCount || importStatus?.phase === "loading"}
          onClick={() => {
            if (!parsed || !provider.models) return;
            const updated = provider.models.map((m) =>
              m.contextWindow === parsed ? m : { ...m, contextWindow: parsed },
            );
            onChange({ ...provider, models: updated });
            setAppliedCount(updated.length);
          }}
        >
          {appliedCount > 0 ? td("models.importApplied") : td("models.importApplyAll")}
        </ConfigButton>
      </div>
      {importStatus && (
        <p className="desktop-model-import-status" role="status">
          {importStatus.phase === "loading"
            ? td("models.importLoading")
            : importStatus.failed > 0
              ? td("models.importPartial", { matched: importStatus.matched, total: importStatus.total })
              : td("models.importDone", { matched: importStatus.matched, total: importStatus.total })}
        </p>
      )}
    </ConfigField>
  );
}
