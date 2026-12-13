"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Select } from "@seecarauto/ui";
import { ApiError, type ApiClient } from "../../lib/api-client";
import {
  loadAllAdminGenerations,
  loadAllAdminMakes,
  loadAllAdminModels,
  loadAllAdminVariants,
  type AdminGenerationSummary,
  type AdminMakeSummary,
  type AdminModelSummary,
  type AdminVariantSummary,
} from "../../lib/vehicles-api";

/**
 * Shared Make -> Model -> Generation -> Variant cascade selector
 * (M04-04 Step 4, §3.3). Used by the applications list filter and by
 * the create/edit form so the reset/race rules live in one place.
 *
 * Rules:
 * - Changing a parent resets every descendant to empty and reloads
 *   the child options for the new parent.
 * - Options load fully (limit=100 pages, Q4-02) including hidden
 *   records (no isVisible filter — admin manages hidden parents too).
 * - A stale options response never overwrites a newer one (per-level
 *   request guard): Make A -> Make B quickly, B answers first, A
 *   answers late — the final options are only B's.
 * - Loading/error are distinct from "optional empty": a failed load
 *   shows a message + retry and reports busy via `onBusyChange`, it
 *   never looks like the user chose nothing.
 * - Edit prefill: the current id + name (via `initialLabels`) always
 *   render, even before options arrive or when the parent is hidden /
 *   absent from the loaded options; loaded options never reset the
 *   current selection.
 * - Variant stays disabled until a Generation is chosen (D-06).
 * - Generation labels carry the year range; `yearTo = null` renders
 *   "nay" (still in production, no upper bound — D-02).
 */

export interface CascadeValue {
  makeId: string;
  modelId: string;
  generationId: string;
  variantId: string;
}

export const EMPTY_CASCADE: CascadeValue = {
  makeId: "",
  modelId: "",
  generationId: "",
  variantId: "",
};

export interface CascadeLabels {
  makeName?: string | null;
  modelName?: string | null;
  generationName?: string | null;
  variantName?: string | null;
}

type Level = "make" | "model" | "generation" | "variant";

interface LevelState<T> {
  items: T[];
  loading: boolean;
  error: string | null;
}

const idle = <T,>(): LevelState<T> => ({
  items: [],
  loading: false,
  error: null,
});

export interface VehicleCascadeSelectProps {
  client: ApiClient;
  value: CascadeValue;
  onChange: (next: CascadeValue) => void;
  /** 2 = Make+Model only (General form); 4 = full cascade. */
  levels?: 2 | 4;
  errors?: Partial<Record<Level, string>>;
  disabled?: boolean;
  idPrefix: string;
  initialLabels?: CascadeLabels;
  /** Reports true while any level is loading or failed (block submit). */
  onBusyChange?: (busy: boolean) => void;
  /** Loaded generation options (form needs the year range, D-02). */
  onGenerationsLoaded?: (generations: AdminGenerationSummary[]) => void;
}

export function VehicleCascadeSelect({
  client,
  value,
  onChange,
  levels = 4,
  errors,
  disabled = false,
  idPrefix,
  initialLabels,
  onBusyChange,
  onGenerationsLoaded,
}: VehicleCascadeSelectProps) {
  const [makes, setMakes] = useState<LevelState<AdminMakeSummary>>(idle);
  const [models, setModels] = useState<LevelState<AdminModelSummary>>(idle);
  const [generations, setGenerations] =
    useState<LevelState<AdminGenerationSummary>>(idle);
  const [variants, setVariants] =
    useState<LevelState<AdminVariantSummary>>(idle);
  const guards = useRef<Record<Level, number>>({
    make: 0,
    model: 0,
    generation: 0,
    variant: 0,
  });

  const load = useCallback(
    async <T,>(
      level: Level,
      setState: (state: LevelState<T>) => void,
      fetchItems: () => Promise<T[]>,
      onLoaded?: (items: T[]) => void,
    ) => {
      const requestId = ++guards.current[level];
      setState({ items: [], loading: true, error: null });
      try {
        const items = await fetchItems();
        if (requestId !== guards.current[level]) return;
        setState({ items, loading: false, error: null });
        onLoaded?.(items);
      } catch (err) {
        if (requestId !== guards.current[level]) return;
        setState({
          items: [],
          loading: false,
          error:
            err instanceof ApiError || err instanceof Error
              ? err.message
              : "Không thể tải danh sách lựa chọn. Vui lòng thử lại.",
        });
      }
    },
    [],
  );

  const loadMakes = useCallback(() => {
    void load("make", setMakes, () => loadAllAdminMakes(client));
  }, [client, load]);

  const loadModels = useCallback(
    (makeId: string) => {
      void load("model", setModels, () => loadAllAdminModels(client, makeId));
    },
    [client, load],
  );

  const loadGenerations = useCallback(
    (modelId: string) => {
      void load(
        "generation",
        setGenerations,
        () => loadAllAdminGenerations(client, modelId),
        onGenerationsLoaded,
      );
    },
    [client, load, onGenerationsLoaded],
  );

  const loadVariants = useCallback(
    (generationId: string) => {
      void load("variant", setVariants, () =>
        loadAllAdminVariants(client, generationId),
      );
    },
    [client, load],
  );

  useEffect(() => {
    loadMakes();
  }, [loadMakes]);

  // Child options follow the selected parent. These effects only LOAD;
  // resetting descendants happens in the change handlers below, so an
  // externally supplied value (edit prefill / restored draft) is never
  // wiped by options arriving.
  useEffect(() => {
    if (value.makeId) loadModels(value.makeId);
    else {
      guards.current.model += 1;
      setModels(idle());
    }
  }, [value.makeId, loadModels]);

  useEffect(() => {
    if (levels < 4) return;
    if (value.modelId) loadGenerations(value.modelId);
    else {
      guards.current.generation += 1;
      setGenerations(idle());
      onGenerationsLoaded?.([]);
    }
  }, [value.modelId, levels, loadGenerations, onGenerationsLoaded]);

  useEffect(() => {
    if (levels < 4) return;
    if (value.generationId) loadVariants(value.generationId);
    else {
      guards.current.variant += 1;
      setVariants(idle());
    }
  }, [value.generationId, levels, loadVariants]);

  const busy =
    makes.loading ||
    models.loading ||
    generations.loading ||
    variants.loading ||
    makes.error !== null ||
    models.error !== null ||
    generations.error !== null ||
    variants.error !== null;

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  function handleMake(nextMakeId: string) {
    onChange({
      makeId: nextMakeId,
      modelId: "",
      generationId: "",
      variantId: "",
    });
  }

  function handleModel(nextModelId: string) {
    onChange({
      ...value,
      modelId: nextModelId,
      generationId: "",
      variantId: "",
    });
  }

  function handleGeneration(nextGenerationId: string) {
    onChange({ ...value, generationId: nextGenerationId, variantId: "" });
  }

  function handleVariant(nextVariantId: string) {
    onChange({ ...value, variantId: nextVariantId });
  }

  // Keep the current selection visible even when it is not (yet) in
  // the loaded options — hidden parent or options still loading.
  function withCurrent<T extends { id: string }>(
    items: T[],
    currentId: string,
    currentLabel: string | null | undefined,
    labelOf: (item: T) => string,
  ): { value: string; label: string }[] {
    const options = items.map((item) => ({
      value: item.id,
      label: labelOf(item),
    }));
    if (currentId && !options.some((option) => option.value === currentId)) {
      options.unshift({ value: currentId, label: currentLabel ?? currentId });
    }
    return options;
  }

  function renderLevelError(
    level: Level,
    state: LevelState<unknown>,
    retry: () => void,
  ) {
    if (!state.error) return null;
    return (
      <div className="mt-1 flex items-center gap-2">
        <p role="alert" className="text-body-sm text-error-600">
          {state.error}
        </p>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          disabled={disabled}
          onClick={retry}
          aria-label={`Thử lại tải danh sách ${level}`}
        >
          Thử lại
        </Button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <Select
          id={`${idPrefix}-make`}
          label="Hãng xe"
          value={value.makeId}
          onChange={handleMake}
          disabled={disabled || makes.loading}
          error={errors?.make}
          options={[
            {
              value: "",
              label: makes.loading ? "Đang tải hãng xe…" : "— Chọn hãng xe —",
            },
            ...withCurrent(
              makes.items,
              value.makeId,
              initialLabels?.makeName,
              (m) => m.name,
            ),
          ]}
        />
        {renderLevelError("make", makes, loadMakes)}
      </div>
      <div>
        <Select
          id={`${idPrefix}-model`}
          label="Dòng xe"
          value={value.modelId}
          onChange={handleModel}
          disabled={disabled || !value.makeId || models.loading}
          error={errors?.model}
          helperText={!value.makeId ? "Chọn hãng xe trước." : undefined}
          options={[
            {
              value: "",
              label: models.loading ? "Đang tải dòng xe…" : "— Chọn dòng xe —",
            },
            ...withCurrent(
              models.items,
              value.modelId,
              initialLabels?.modelName,
              (m) => m.name,
            ),
          ]}
        />
        {renderLevelError("model", models, () => loadModels(value.makeId))}
      </div>
      {levels === 4 ? (
        <>
          <div>
            <Select
              id={`${idPrefix}-generation`}
              label="Thế hệ"
              value={value.generationId}
              onChange={handleGeneration}
              disabled={disabled || !value.modelId || generations.loading}
              error={errors?.generation}
              helperText={!value.modelId ? "Chọn dòng xe trước." : undefined}
              options={[
                {
                  value: "",
                  label: generations.loading
                    ? "Đang tải thế hệ…"
                    : "— Không chọn —",
                },
                ...withCurrent(
                  generations.items,
                  value.generationId,
                  initialLabels?.generationName,
                  (g) => `${g.name} (${g.yearFrom}–${g.yearTo ?? "nay"})`,
                ),
              ]}
            />
            {renderLevelError("generation", generations, () =>
              loadGenerations(value.modelId),
            )}
          </div>
          <div>
            <Select
              id={`${idPrefix}-variant`}
              label="Phiên bản"
              value={value.variantId}
              onChange={handleVariant}
              disabled={disabled || !value.generationId || variants.loading}
              error={errors?.variant}
              helperText={
                !value.generationId
                  ? "Chọn thế hệ trước để chọn phiên bản."
                  : undefined
              }
              options={[
                {
                  value: "",
                  label: variants.loading
                    ? "Đang tải phiên bản…"
                    : "— Không chọn —",
                },
                ...withCurrent(
                  variants.items,
                  value.variantId,
                  initialLabels?.variantName,
                  (v) => v.name,
                ),
              ]}
            />
            {renderLevelError("variant", variants, () =>
              loadVariants(value.generationId),
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
