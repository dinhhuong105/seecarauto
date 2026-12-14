"use client";

/**
 * Vehicle cascade selector (M04-07 Step 4, plan S4-C02/C04/C05/C08).
 *
 * Hãng → Dòng → Năm xe → Cấu hình. The configuration step appears
 * only when the chosen year (or General) has MORE THAN ONE
 * application — the first configuration is never picked silently
 * and products are never merged across configurations. The
 * "Mọi năm (cấu hình chung)" year option exists only when a
 * General (year=null) application really exists, and only an
 * explicit customer choice selects it.
 *
 * Race guard: every level has a request token + AbortController;
 * changing a parent aborts and invalidates the child's in-flight
 * request, so a late response for the old parent can never
 * overwrite the new selection. Each level has its own
 * loading / error (+ manual retry) / empty state.
 *
 * Completing a selection writes the shared session selection and
 * navigates to the vehicle page (`?year=&applicationId=`; General
 * carries applicationId only, no year).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  applicationLabel,
  listVehicleApplications,
  listVehicleMakes,
  listVehicleModels,
  vehiclePageUrl,
  type VehicleApplication,
  type VehicleMake,
  type VehicleModel,
} from "../../lib/vehicles-api";
import {
  useVehicleSelection,
  type VehicleSelection,
} from "./VehicleSelectionProvider";

export interface VehicleSelectorProps {
  initialMakeSlug?: string;
  initialModelSlug?: string;
  /** Notified after the shared selection is set (navigation still happens). */
  onSelect?: (selection: VehicleSelection) => void;
}

type LevelStatus = "idle" | "loading" | "ready" | "error";

interface Level<T> {
  status: LevelStatus;
  items: T[];
}

const IDLE: Level<never> = { status: "idle", items: [] };
const GENERAL_VALUE = "general";
const CONTACT_PHONE = "0886706338";

const selectClassName =
  "w-full rounded-sm border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 focus:outline-none focus:ring-2 focus:ring-primary-500 disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:text-neutral-500";
const labelClassName = "mb-1 block text-sm font-semibold text-neutral-900";
const hintClassName = "mt-1 text-sm text-neutral-500";
const errorClassName = "mt-1 text-sm text-red-600";
const retryClassName =
  "mt-1 rounded-sm border border-neutral-300 bg-white px-3 py-1 text-sm font-semibold text-primary-700 hover:bg-primary-50 focus:outline-none focus:ring-2 focus:ring-primary-500";

function configurationOptionLabel(
  app: VehicleApplication,
  index: number,
): string {
  const parts = [app.generationName, app.variantName].filter(
    (part): part is string => part !== null && part !== "",
  );
  return parts.length > 0 ? parts.join(" · ") : `Cấu hình ${index + 1}`;
}

export default function VehicleSelector({
  initialMakeSlug,
  initialModelSlug,
  onSelect,
}: VehicleSelectorProps) {
  const router = useRouter();
  const { setSelection } = useVehicleSelection();
  const baseId = useId();

  const [makes, setMakes] = useState<Level<VehicleMake>>(IDLE);
  const [models, setModels] = useState<Level<VehicleModel>>(IDLE);
  const [applications, setApplications] =
    useState<Level<VehicleApplication>>(IDLE);

  const [makeSlug, setMakeSlug] = useState("");
  const [modelId, setModelId] = useState("");
  /** "" | "general" | "<year>" */
  const [yearChoice, setYearChoice] = useState("");
  const [configurationId, setConfigurationId] = useState("");

  // Race guard: per-level monotonic token + AbortController.
  const tokens = useRef({ makes: 0, models: 0, applications: 0 });
  const controllers = useRef<{
    makes: AbortController | null;
    models: AbortController | null;
    applications: AbortController | null;
  }>({ makes: null, models: null, applications: null });

  const beginRequest = useCallback(
    (level: keyof typeof tokens.current): { token: number; signal: AbortSignal } => {
      controllers.current[level]?.abort();
      const controller = new AbortController();
      controllers.current[level] = controller;
      tokens.current[level] += 1;
      return { token: tokens.current[level], signal: controller.signal };
    },
    [],
  );

  const isCurrent = useCallback(
    (level: keyof typeof tokens.current, token: number) =>
      tokens.current[level] === token,
    [],
  );

  /** Invalidate + abort a level without starting a new request. */
  const invalidate = useCallback((level: keyof typeof tokens.current) => {
    controllers.current[level]?.abort();
    controllers.current[level] = null;
    tokens.current[level] += 1;
  }, []);

  const loadMakes = useCallback(async () => {
    const { token, signal } = beginRequest("makes");
    setMakes({ status: "loading", items: [] });
    try {
      const items = await listVehicleMakes({ signal });
      if (!isCurrent("makes", token)) return;
      setMakes({ status: "ready", items });
    } catch {
      if (!isCurrent("makes", token)) return;
      setMakes({ status: "error", items: [] });
    }
  }, [beginRequest, isCurrent]);

  const loadModels = useCallback(
    async (slug: string) => {
      const { token, signal } = beginRequest("models");
      setModels({ status: "loading", items: [] });
      try {
        const items = await listVehicleModels(slug, { signal });
        if (!isCurrent("models", token)) return;
        setModels({ status: "ready", items });
      } catch {
        if (!isCurrent("models", token)) return;
        setModels({ status: "error", items: [] });
      }
    },
    [beginRequest, isCurrent],
  );

  const loadApplications = useCallback(
    async (selectedModelId: string) => {
      const { token, signal } = beginRequest("applications");
      setApplications({ status: "loading", items: [] });
      try {
        const items = await listVehicleApplications(
          { modelId: selectedModelId },
          { signal },
        );
        if (!isCurrent("applications", token)) return;
        setApplications({ status: "ready", items });
      } catch {
        if (!isCurrent("applications", token)) return;
        setApplications({ status: "error", items: [] });
      }
    },
    [beginRequest, isCurrent],
  );

  useEffect(() => {
    void loadMakes();
    const currentControllers = controllers.current;
    const currentTokens = tokens.current;
    return () => {
      currentControllers.makes?.abort();
      currentControllers.models?.abort();
      currentControllers.applications?.abort();
      currentTokens.makes += 1;
      currentTokens.models += 1;
      currentTokens.applications += 1;
    };
  }, [loadMakes]);

  const completeSelection = useCallback(
    (app: VehicleApplication) => {
      const selection: VehicleSelection = {
        makeSlug: app.makeSlug,
        modelSlug: app.modelSlug,
        applicationId: app.id,
        year: app.year,
        label: applicationLabel(app),
      };
      setSelection(selection);
      onSelect?.(selection);
      router.push(
        vehiclePageUrl(app.makeSlug, app.modelSlug, app.year, app.id),
      );
    },
    [onSelect, router, setSelection],
  );

  const handleMakeChange = useCallback(
    (slug: string) => {
      setMakeSlug(slug);
      // Changing the parent resets every child level.
      setModelId("");
      setYearChoice("");
      setConfigurationId("");
      invalidate("applications");
      setApplications(IDLE);
      if (slug === "") {
        invalidate("models");
        setModels(IDLE);
      } else {
        void loadModels(slug);
      }
    },
    [invalidate, loadModels],
  );

  const handleModelChange = useCallback(
    (selectedModelId: string) => {
      setModelId(selectedModelId);
      setYearChoice("");
      setConfigurationId("");
      if (selectedModelId === "") {
        invalidate("applications");
        setApplications(IDLE);
      } else {
        void loadApplications(selectedModelId);
      }
    },
    [invalidate, loadApplications],
  );

  // Initial slugs (vehicle page / deep link): apply once each, only
  // when the slug really exists in the loaded list.
  const initialMakeApplied = useRef(false);
  useEffect(() => {
    if (initialMakeApplied.current || !initialMakeSlug) return;
    if (makes.status !== "ready") return;
    initialMakeApplied.current = true;
    if (makes.items.some((make) => make.slug === initialMakeSlug)) {
      handleMakeChange(initialMakeSlug);
    }
  }, [handleMakeChange, initialMakeSlug, makes]);

  const initialModelApplied = useRef(false);
  useEffect(() => {
    if (initialModelApplied.current || !initialModelSlug) return;
    if (models.status !== "ready") return;
    initialModelApplied.current = true;
    const model = models.items.find((item) => item.slug === initialModelSlug);
    if (model) handleModelChange(model.id);
  }, [handleModelChange, initialModelSlug, models]);

  const years = useMemo(() => {
    const unique = new Set<number>();
    for (const app of applications.items) {
      if (app.year !== null) unique.add(app.year);
    }
    return [...unique].sort((a, b) => b - a);
  }, [applications.items]);

  const generalApplications = useMemo(
    () => applications.items.filter((app) => app.year === null),
    [applications.items],
  );

  const chosenApplications = useMemo(() => {
    if (yearChoice === "") return [];
    if (yearChoice === GENERAL_VALUE) return generalApplications;
    const year = Number(yearChoice);
    return applications.items.filter((app) => app.year === year);
  }, [applications.items, generalApplications, yearChoice]);

  const needsConfigurationChoice = chosenApplications.length > 1;

  const handleYearChange = (value: string) => {
    setYearChoice(value);
    setConfigurationId("");
    if (value === "") return;
    const matching =
      value === GENERAL_VALUE
        ? generalApplications
        : applications.items.filter((app) => app.year === Number(value));
    // Exactly one application → done. More than one → the customer
    // must pick the configuration; never auto-pick the first.
    if (matching.length === 1) completeSelection(matching[0]);
  };

  const handleConfigurationChange = (applicationId: string) => {
    setConfigurationId(applicationId);
    const app = chosenApplications.find((item) => item.id === applicationId);
    if (app) completeSelection(app);
  };

  const applicationsEmpty =
    applications.status === "ready" && applications.items.length === 0;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor={`${baseId}-make`} className={labelClassName}>
          Hãng xe
        </label>
        <select
          id={`${baseId}-make`}
          className={selectClassName}
          value={makeSlug}
          disabled={makes.status !== "ready" || makes.items.length === 0}
          onChange={(event) => handleMakeChange(event.target.value)}
        >
          <option value="">Chọn hãng xe</option>
          {makes.items.map((make) => (
            <option key={make.id} value={make.slug}>
              {make.name}
            </option>
          ))}
        </select>
        {makes.status === "loading" ? (
          <p className={hintClassName}>Đang tải hãng xe…</p>
        ) : null}
        {makes.status === "error" ? (
          <>
            <p role="alert" className={errorClassName}>
              Không tải được danh sách hãng xe. Vui lòng thử lại.
            </p>
            <button
              type="button"
              className={retryClassName}
              aria-label="Thử lại tải hãng xe"
              onClick={() => void loadMakes()}
            >
              Thử lại
            </button>
          </>
        ) : null}
        {makes.status === "ready" && makes.items.length === 0 ? (
          <p className={hintClassName}>
            Chưa có hãng xe nào. Liên hệ Zalo {CONTACT_PHONE} để được hỗ trợ.
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor={`${baseId}-model`} className={labelClassName}>
          Dòng xe
        </label>
        <select
          id={`${baseId}-model`}
          className={selectClassName}
          value={modelId}
          disabled={
            makeSlug === "" ||
            models.status !== "ready" ||
            models.items.length === 0
          }
          onChange={(event) => handleModelChange(event.target.value)}
        >
          <option value="">
            {makeSlug === "" ? "Chọn hãng xe trước" : "Chọn dòng xe"}
          </option>
          {models.items.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name}
            </option>
          ))}
        </select>
        {models.status === "loading" ? (
          <p className={hintClassName}>Đang tải dòng xe…</p>
        ) : null}
        {models.status === "error" ? (
          <>
            <p role="alert" className={errorClassName}>
              Không tải được danh sách dòng xe. Vui lòng thử lại.
            </p>
            <button
              type="button"
              className={retryClassName}
              aria-label="Thử lại tải dòng xe"
              onClick={() => void loadModels(makeSlug)}
            >
              Thử lại
            </button>
          </>
        ) : null}
        {models.status === "ready" && models.items.length === 0 ? (
          <p className={hintClassName}>
            Hãng này chưa có dòng xe nào. Liên hệ Zalo {CONTACT_PHONE} để được
            hỗ trợ.
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor={`${baseId}-year`} className={labelClassName}>
          Năm xe
        </label>
        <select
          id={`${baseId}-year`}
          className={selectClassName}
          value={yearChoice}
          disabled={
            modelId === "" ||
            applications.status !== "ready" ||
            applications.items.length === 0
          }
          onChange={(event) => handleYearChange(event.target.value)}
        >
          <option value="">
            {modelId === "" ? "Chọn dòng xe trước" : "Chọn năm xe"}
          </option>
          {years.map((year) => (
            <option key={year} value={String(year)}>
              {year}
            </option>
          ))}
          {generalApplications.length > 0 ? (
            <option value={GENERAL_VALUE}>Mọi năm (cấu hình chung)</option>
          ) : null}
        </select>
        <p className={hintClassName}>
          Lưu ý: Năm xe có thể là năm đời xe hoặc năm lưu hành tại Việt Nam
          tùy nguồn dữ liệu. Hãy chọn năm khớp với xe của bạn và kiểm tra lại
          khi đặt hàng.
        </p>
        {applications.status === "loading" ? (
          <p className={hintClassName}>Đang tải năm xe…</p>
        ) : null}
        {applications.status === "error" ? (
          <>
            <p role="alert" className={errorClassName}>
              Không tải được dữ liệu năm xe. Vui lòng thử lại.
            </p>
            <button
              type="button"
              className={retryClassName}
              aria-label="Thử lại tải năm xe"
              onClick={() => void loadApplications(modelId)}
            >
              Thử lại
            </button>
          </>
        ) : null}
        {applicationsEmpty ? (
          <p className={hintClassName}>
            Dòng xe này chưa có dữ liệu năm xe — danh mục năm có thể chưa đầy
            đủ. Liên hệ{" "}
            <a
              href={`https://zalo.me/${CONTACT_PHONE}`}
              className="font-semibold text-primary-700 hover:underline"
            >
              Zalo {CONTACT_PHONE}
            </a>{" "}
            hoặc gọi{" "}
            <a
              href={`tel:${CONTACT_PHONE}`}
              className="font-semibold text-primary-700 hover:underline"
            >
              {CONTACT_PHONE}
            </a>{" "}
            để được hỗ trợ.
          </p>
        ) : null}
      </div>

      {needsConfigurationChoice ? (
        <div>
          <label htmlFor={`${baseId}-configuration`} className={labelClassName}>
            Cấu hình xe
          </label>
          <select
            id={`${baseId}-configuration`}
            className={selectClassName}
            value={configurationId}
            onChange={(event) =>
              handleConfigurationChange(event.target.value)
            }
          >
            <option value="">Chọn cấu hình (thế hệ/phiên bản)</option>
            {chosenApplications.map((app, index) => (
              <option key={app.id} value={app.id}>
                {configurationOptionLabel(app, index)}
              </option>
            ))}
          </select>
          <p className={hintClassName}>
            {yearChoice === GENERAL_VALUE
              ? "Có nhiều cấu hình chung cho dòng xe này — vui lòng chọn đúng thế hệ/phiên bản của xe bạn."
              : "Năm này có nhiều cấu hình — vui lòng chọn đúng thế hệ/phiên bản của xe bạn."}{" "}
            Không chắc chắn, liên hệ Zalo {CONTACT_PHONE}.
          </p>
        </div>
      ) : null}
    </div>
  );
}
