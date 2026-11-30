"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  FileCode2,
  ImagePlus,
  Layers,
  Lock,
  Move,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Type,
  Unlock,
} from "lucide-react";
import {
  clampAllElementsToPrintableZone,
  clampElementToPrintableZone,
  computeFittedArtworkSizeMm,
  generateProofSvgDataUrl,
  isRenderableArtworkUrl,
  MAX_ARTWORK_FILE_SIZE_BYTES,
  resolvePrintableZoneBounds,
  SUPPORTED_ARTWORK_FORMATS,
  validateArtworkUploadFile,
  type DesignerCanvasElement,
} from "@/lib/print-engine";
import { prepareUploadedArtworkAsset } from "@/lib/print-engine/artwork-preview";
import { DIVISION_CATALOG_META } from "@/lib/catalog/divisions";
import type {
  OrderRow,
  Orientation,
  ProductDivision,
  ProductionOutputRow,
  ProductRow,
  ProofVersionRow,
  SessionUser,
} from "@/types";

export interface PrintDesignerStudioProps {
  products: readonly ProductRow[];
  initialDivision?: ProductDivision;
  initialOrder?: OrderRow | null;
  initialProofVersions?: readonly ProofVersionRow[];
  initialProductionOutputs?: readonly ProductionOutputRow[];
  sessionUser: Pick<SessionUser, "id" | "email" | "fullName" | "role"> | null;
}

const FONT_FAMILIES = [
  "Inter",
  "Oswald",
  "JetBrains Mono",
  "Space Grotesk",
  "Archivo Black",
] as const;

function resolveCanvasFontFamilyCss(fontFamily?: string): string {
  switch (fontFamily) {
    case "Oswald":
      return "var(--font-oswald), 'Oswald', Impact, 'Arial Narrow', sans-serif";
    case "JetBrains Mono":
      return "var(--font-jetbrains-mono), 'JetBrains Mono', Consolas, monospace";
    case "Space Grotesk":
      return "var(--font-space-grotesk), 'Space Grotesk', 'Trebuchet MS', sans-serif";
    case "Archivo Black":
      return "var(--font-archivo-black), 'Archivo Black', 'Arial Black', sans-serif";
    case "Inter":
    default:
      return "var(--font-inter), 'Inter', Arial, sans-serif";
  }
}

const PRESET_COLORS = [
  "#18181B",
  "#EA580C",
  "#DC2626",
  "#0284C7",
  "#059669",
  "#4F46E5",
  "#FFFFFF",
] as const;

export function PrintDesignerStudio({
  products,
  initialDivision = "race_event_numbers",
  initialOrder = null,
  initialProofVersions = [],
  initialProductionOutputs = [],
  sessionUser,
}: PrintDesignerStudioProps) {
  // Product & Dimension configuration
  const [selectedProductId, setSelectedProductId] = useState<string>(() => {
    if (initialOrder) {
      return initialOrder.product_id;
    }
    const matched = products.find((p) => p.division === initialDivision);
    return matched?.id ?? products[0].id;
  });

  const activeProduct = useMemo(() => {
    return (
      products.find((p) => p.id === selectedProductId) ?? products[0]
    );
  }, [products, selectedProductId]);

  const divMeta = DIVISION_CATALOG_META[activeProduct.division];

  const [widthMm, setWidthMm] = useState<number>(
    initialOrder?.config?.width_mm ?? divMeta.defaultWidthMm
  );
  const [heightMm, setHeightMm] = useState<number>(
    initialOrder?.config?.height_mm ?? divMeta.defaultHeightMm
  );
  const [materialId, setMaterialId] = useState<string>(
    initialOrder?.config?.material_id ?? activeProduct.materials[0]?.id ?? ""
  );
  const [orientation, setOrientation] = useState<Orientation>(
    initialOrder?.config?.orientation ??
      activeProduct.orientations[0] ??
      "landscape"
  );
  const [quantity, setQuantity] = useState<number>(
    initialOrder?.config?.quantity ?? 100
  );
  const [designTitle, setDesignTitle] = useState<string>(
    initialOrder
      ? `${initialOrder.order_number} // ${activeProduct.name}`
      : `${activeProduct.name} Spec v1`
  );

  // Printable Zone Bounds in mm
  const bounds = useMemo(() => {
    return resolvePrintableZoneBounds(activeProduct, {
      width_mm: widthMm,
      height_mm: heightMm,
    });
  }, [activeProduct, widthMm, heightMm]);

  // Initial Canvas Layers (Clamped strictly inside printable zone)
  const [elements, setElements] = useState<DesignerCanvasElement[]>(() => {
    const initialBounds = resolvePrintableZoneBounds(activeProduct, {
      width_mm: initialOrder?.config?.width_mm ?? divMeta.defaultWidthMm,
      height_mm: initialOrder?.config?.height_mm ?? divMeta.defaultHeightMm,
    });

    const seedTextWidth = Math.min(80, initialBounds.printableWidthMm * 0.7);
    const seedTextHeight = Math.min(24, initialBounds.printableHeightMm * 0.3);

    const firstLayer = clampElementToPrintableZone<DesignerCanvasElement>(
      {
        id: "layer-text-1",
        kind: "text",
        name: "Primary Event / Brand Header",
        xMm:
          initialBounds.minXMm +
          (initialBounds.printableWidthMm - seedTextWidth) / 2,
        yMm:
          initialBounds.minYMm +
          (initialBounds.printableHeightMm - seedTextHeight) / 2,
        widthMm: seedTextWidth,
        heightMm: seedTextHeight,
        rotationDeg: 0,
        text: "CAPE TRAIL 1001",
        fontFamily: "Oswald",
        fontSizePt: 28,
        colorHex: "#18181B",
      },
      initialBounds
    ).element;

    return [firstLayer];
  });

  const [selectedElementId, setSelectedElementId] = useState<string | null>(
    elements[0]?.id ?? null
  );
  const [clampBannerMessage, setClampBannerMessage] = useState<string | null>(
    null
  );
  const [artworkError, setArtworkError] = useState<string | null>(null);

  // Interactive Pointer Dragging State on SVG Canvas
  const svgCanvasRef = useRef<SVGSVGElement | null>(null);
  const [dragState, setDragState] = useState<{
    elementId: string;
    startClientX: number;
    startClientY: number;
    initialXMm: number;
    initialYMm: number;
  } | null>(null);

  // Saved Design & Proof Versioning State
  const [isSavingDesign, setIsSavingDesign] = useState<boolean>(false);
  const [savedDesignId, setSavedDesignId] = useState<string | null>(
    initialOrder?.design_id ?? null
  );
  const [proofSnapshotUrl, setProofSnapshotUrl] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const [proofVersions, setProofVersions] = useState<ProofVersionRow[]>(() =>
    initialProofVersions.length > 0
      ? [...initialProofVersions]
      : [
          {
            id: "40000000-0000-0000-0000-000000000001",
            order_id:
              initialOrder?.id ?? "30000000-0000-0000-0000-000000000001",
            version_number: 1,
            preview_url:
              "/production/WTP-2026-0001_race_event_numbers_20261128/proof_composite_300dpi.png",
            status: "PENDING",
            change_notes:
              "Initial preflight digital proof generated with bleed and printable-zone guides.",
            approved_by: null,
            approved_at: null,
            created_at: "2026-11-28T10:00:00Z",
          },
        ]
  );

  const [productionOutputs, setProductionOutputs] = useState<
    ProductionOutputRow[]
  >(() =>
    initialProductionOutputs.length > 0
      ? [...initialProductionOutputs]
      : [
          {
            id: "50000000-0000-0000-0000-000000000001",
            order_id:
              initialOrder?.id ?? "30000000-0000-0000-0000-000000000001",
            output_dir_name:
              "WTP-2026-0001_race_event_numbers_2026-11-28_Output",
            pdf_path:
              "/production/WTP-2026-0001_race_event_numbers_2026-11-28_Output/press_ready_300dpi_cmyk.pdf",
            png_path:
              "/production/WTP-2026-0001_race_event_numbers_2026-11-28_Output/proof_composite_300dpi.png",
            csv_zip_or_files: [
              {
                type: "csv",
                filename: "variable_data_1001_1250.csv",
                path: "/production/WTP-2026-0001_race_event_numbers_2026-11-28_Output/variable_data_1001_1250.csv",
              },
              {
                type: "zip",
                filename: "production_bundle.zip",
                path: "/production/WTP-2026-0001_race_event_numbers_2026-11-28_Output/production_bundle.zip",
              },
            ],
            is_unlocked: false,
            generated_at: "2026-11-28T10:00:00Z",
          },
        ]
  );

  const [changeRequestNotes, setChangeRequestNotes] = useState<string>("");
  const [proofActionError, setProofActionError] = useState<string | null>(null);
  const [isProcessingProof, setIsProcessingProof] = useState<boolean>(false);

  // Strict Approval Gate Computed State
  const hasApprovedProof = useMemo(
    () => proofVersions.some((p) => p.status === "APPROVED"),
    [proofVersions]
  );
  const isProductionUnlocked = useMemo(
    () =>
      hasApprovedProof &&
      productionOutputs.length > 0 &&
      productionOutputs.every((o) => o.is_unlocked === true),
    [hasApprovedProof, productionOutputs]
  );

  const selectedElement = useMemo(
    () => elements.find((el) => el.id === selectedElementId) ?? null,
    [elements, selectedElementId]
  );

  // Switch product & re-clamp all existing layers into the new product's printable zone
  function handleProductChange(newProductId: string) {
    const nextProd =
      products.find((p) => p.id === newProductId) ?? products[0];
    const nextMeta = DIVISION_CATALOG_META[nextProd.division];
    const nextW = Math.min(
      nextProd.max_width_mm,
      Math.max(nextProd.min_width_mm, nextMeta.defaultWidthMm)
    );
    const nextH = Math.min(
      nextProd.max_height_mm,
      Math.max(nextProd.min_height_mm, nextMeta.defaultHeightMm)
    );

    const nextBounds = resolvePrintableZoneBounds(nextProd, {
      width_mm: nextW,
      height_mm: nextH,
    });

    const { elements: reclamped, anyClamped } =
      clampAllElementsToPrintableZone(elements, nextBounds);

    setSelectedProductId(nextProd.id);
    setWidthMm(nextW);
    setHeightMm(nextH);
    setMaterialId(nextProd.materials[0]?.id ?? "");
    setOrientation(nextProd.orientations[0] ?? "landscape");
    setElements(reclamped);
    if (anyClamped) {
      setClampBannerMessage(
        "Layers automatically clamped to fit the new product's safe printable zone."
      );
    }
  }

  // Update canvas dimensions & clamp all layers
  function handleDimensionUpdate(nextW: number, nextH: number) {
    const clampedW = Math.min(
      activeProduct.max_width_mm,
      Math.max(activeProduct.min_width_mm, nextW)
    );
    const clampedH = Math.min(
      activeProduct.max_height_mm,
      Math.max(activeProduct.min_height_mm, nextH)
    );
    setWidthMm(clampedW);
    setHeightMm(clampedH);

    const nextBounds = resolvePrintableZoneBounds(activeProduct, {
      width_mm: clampedW,
      height_mm: clampedH,
    });
    const { elements: reclamped, anyClamped } =
      clampAllElementsToPrintableZone(elements, nextBounds);
    setElements(reclamped);
    if (anyClamped) {
      setClampBannerMessage(
        `Layers clamped to stay inside printable zone [${nextBounds.minXMm}..${nextBounds.maxXMm}mm × ${nextBounds.minYMm}..${nextBounds.maxYMm}mm].`
      );
    }
  }

  // Update a single layer with strict printable-zone clamping
  function updateSelectedElement(patch: Partial<DesignerCanvasElement>) {
    if (!selectedElementId) return;

    setElements((prev) =>
      prev.map((el) => {
        if (el.id !== selectedElementId) return el;
        const candidate: DesignerCanvasElement = { ...el, ...patch };
        const clampedResult = clampElementToPrintableZone(candidate, bounds);
        if (clampedResult.wasClamped) {
          setClampBannerMessage(
            `Clamped (${clampedResult.clampedAxes.join(", ").toUpperCase()}): Artwork cannot cross outside the green printable zone (${bounds.minXMm}–${bounds.maxXMm}mm, ${bounds.minYMm}–${bounds.maxYMm}mm).`
          );
        } else {
          setClampBannerMessage(null);
        }
        return clampedResult.element;
      })
    );
  }

  // Add a new text layer inside the printable zone
  function handleAddTextLayer() {
    const defaultW = Math.min(70, bounds.printableWidthMm * 0.65);
    const defaultH = Math.min(18, bounds.printableHeightMm * 0.25);

    const newElement = clampElementToPrintableZone<DesignerCanvasElement>(
      {
        id: `layer-text-${Date.now()}`,
        kind: "text",
        name: `Text Layer #${elements.length + 1}`,
        xMm: bounds.minXMm + (bounds.printableWidthMm - defaultW) / 2,
        yMm: bounds.minYMm + (bounds.printableHeightMm - defaultH) / 2,
        widthMm: defaultW,
        heightMm: defaultH,
        rotationDeg: 0,
        text: "CUSTOM PRINT TEXT",
        fontFamily: "Inter",
        fontSizePt: 22,
        colorHex: "#18181B",
      },
      bounds
    ).element;

    setElements((prev) => [...prev, newElement]);
    setSelectedElementId(newElement.id);
    setClampBannerMessage(null);
  }

  // Validate and add an uploaded artwork / logo layer (PDF, SVG, AI, PNG)
  async function handleArtworkFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    setArtworkError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateArtworkUploadFile({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      maxSizeBytes: MAX_ARTWORK_FILE_SIZE_BYTES,
    });

    if (!validation.ok) {
      setArtworkError(validation.message);
      e.target.value = "";
      return;
    }

    try {
      const prepared = await prepareUploadedArtworkAsset(file, validation.format);
      const fitted = computeFittedArtworkSizeMm(
        prepared.naturalWidth,
        prepared.naturalHeight,
        bounds
      );

      const newArtworkLayer = clampElementToPrintableZone<DesignerCanvasElement>(
        {
          id: `layer-art-${Date.now()}`,
          kind: "artwork",
          name: file.name,
          xMm: bounds.minXMm + (bounds.printableWidthMm - fitted.widthMm) / 2,
          yMm: bounds.minYMm + (bounds.printableHeightMm - fitted.heightMm) / 2,
          widthMm: fitted.widthMm,
          heightMm: fitted.heightMm,
          rotationDeg: 0,
          artworkUrl: prepared.artworkUrl,
          artworkFileName: file.name,
          artworkFormat: validation.format,
          artworkFileSizeBytes: validation.sizeBytes,
        },
        bounds
      ).element;

      setElements((prev) => [...prev, newArtworkLayer]);
      setSelectedElementId(newArtworkLayer.id);
      setStatusToast(
        prepared.previewMode === "fallback"
          ? `Attached ${validation.format} '${file.name}' (${(validation.sizeBytes / 1024).toFixed(1)} KB) inside printable zone (fallback card: ${prepared.fallbackReason ?? "preview unavailable"}).`
          : `Validated & rendered ${validation.format} artwork '${file.name}' (${(validation.sizeBytes / 1024).toFixed(1)} KB) inside printable zone.`
      );
    } catch (err) {
      setArtworkError(
        err instanceof Error
          ? `Failed to process uploaded artwork: ${err.message}`
          : "Failed to process uploaded artwork."
      );
    } finally {
      e.target.value = "";
    }
  }

  function handleDeleteSelectedLayer() {
    if (!selectedElementId) return;
    setElements((prev) => {
      const remaining = prev.filter((el) => el.id !== selectedElementId);
      setSelectedElementId(remaining[0]?.id ?? null);
      return remaining;
    });
  }

  // Pointer Dragging Handlers on the SVG Canvas with real-time printable-zone clamping
  function handleCanvasPointerDown(
    e: React.PointerEvent<SVGGElement>,
    element: DesignerCanvasElement
  ) {
    e.stopPropagation();
    setSelectedElementId(element.id);
    setDragState({
      elementId: element.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialXMm: element.xMm,
      initialYMm: element.yMm,
    });
  }

  function handleCanvasPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!dragState || !svgCanvasRef.current) return;

    const rect = svgCanvasRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const mmPerPxX = bounds.totalWidthMm / rect.width;
    const mmPerPxY = bounds.totalHeightMm / rect.height;

    const deltaXMm = (e.clientX - dragState.startClientX) * mmPerPxX;
    const deltaYMm = (e.clientY - dragState.startClientY) * mmPerPxY;

    setElements((prev) =>
      prev.map((el) => {
        if (el.id !== dragState.elementId) return el;
        const candidate = {
          ...el,
          xMm: dragState.initialXMm + deltaXMm,
          yMm: dragState.initialYMm + deltaYMm,
        };
        const clamped = clampElementToPrintableZone(candidate, bounds);
        if (clamped.wasClamped) {
          setClampBannerMessage(
            `Clamped (${clamped.clampedAxes.join(", ").toUpperCase()}): Element constrained to safe printable zone [${bounds.minXMm}..${bounds.maxXMm}mm, ${bounds.minYMm}..${bounds.maxYMm}mm].`
          );
        } else {
          setClampBannerMessage(null);
        }
        return clamped.element;
      })
    );
  }

  function handleCanvasPointerUp() {
    setDragState(null);
  }

  // Generate Live Proof Snapshot Data URL
  function handleGenerateProofSnapshot(): string {
    const dataUrl = generateProofSvgDataUrl({
      bounds,
      elements,
      title: designTitle,
    });
    setProofSnapshotUrl(dataUrl);
    return dataUrl;
  }

  // Save Design & Stage Proof Version
  async function handleSaveDesignAndStageProof(stageNewProof: boolean) {
    setIsSavingDesign(true);
    setStatusToast(null);
    setProofActionError(null);

    const snapshotUrl = handleGenerateProofSnapshot();

    try {
      const response = await fetch("/api/designs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: activeProduct.id,
          productSlug: activeProduct.slug,
          orderId: stageNewProof ? initialOrder?.id : null,
          title: designTitle,
          config: {
            width_mm: widthMm,
            height_mm: heightMm,
            material_id: materialId,
            orientation,
            quantity,
          },
          elements,
          uploadedArtworkUrl:
            elements.find((el) => el.kind === "artwork" && isRenderableArtworkUrl(el.artworkUrl))
              ?.artworkUrl ?? null,
          attachProofToOrder: stageNewProof && Boolean(initialOrder?.id),
        }),
      });

      if (response.ok) {
        const data = await response.json();
        setSavedDesignId(data.design.id);
        if (data.stagedProof) {
          setProofVersions((prev) => [...prev, data.stagedProof]);
          // Staging a new PENDING proof locks production outputs until approved
          setProductionOutputs((prev) =>
            prev.map((o) => ({ ...o, is_unlocked: false }))
          );
        }
        setStatusToast(
          stageNewProof
            ? `Saved design (${data.design.id.slice(0, 8)}) and staged Proof v${data.stagedProof?.version_number ?? proofVersions.length + 1} [PENDING].`
            : `Saved design '${data.design.title}' to designs table.`
        );
      } else {
        // Fallback local preview state when running in guest/offline mode without live Supabase session
        const nextVer =
          proofVersions.length > 0
            ? Math.max(...proofVersions.map((p) => p.version_number)) + 1
            : 1;
        if (stageNewProof) {
          const localProof: ProofVersionRow = {
            id: `proof-local-v${nextVer}`,
            order_id:
              initialOrder?.id ?? "30000000-0000-0000-0000-000000000001",
            version_number: nextVer,
            preview_url: snapshotUrl,
            status: "PENDING",
            change_notes: `Proof v${nextVer} generated from Web-to-Print Designer Canvas.`,
            approved_by: null,
            approved_at: null,
            created_at: new Date().toISOString(),
          };
          setProofVersions((prev) => [...prev, localProof]);
          setProductionOutputs((prev) =>
            prev.map((o) => ({ ...o, is_unlocked: false }))
          );
          setStatusToast(
            `Generated Proof Snapshot & staged Proof v${nextVer} [PENDING]. Production outputs remain LOCKED until approval.`
          );
        } else {
          setSavedDesignId(`design-local-${Date.now()}`);
          setStatusToast("Generated clamped proof snapshot & saved canvas state.");
        }
      }
    } catch {
      setStatusToast("Generated local proof preview snapshot.");
    } finally {
      setIsSavingDesign(false);
    }
  }

  // Approve a Proof Version -> Unlocks production_outputs
  async function handleApproveProof(proof: ProofVersionRow) {
    setIsProcessingProof(true);
    setProofActionError(null);

    try {
      const response = await fetch(`/api/proofs/${proof.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "APPROVE" }),
      });

      if (response.ok) {
        const result = await response.json();
        setProofVersions((prev) =>
          prev.map((p) => (p.id === proof.id ? result.proofVersion : p))
        );
        setProductionOutputs((prev) =>
          prev.map((o) => ({ ...o, is_unlocked: true }))
        );
        setStatusToast(
          `Proof v${proof.version_number} APPROVED. Production output vault is now UNLOCKED.`
        );
        return;
      }
    } catch {
      // Fall through to deterministic state transition for local demo
    } finally {
      setIsProcessingProof(false);
    }

    const nowIso = new Date().toISOString();
    setProofVersions((prev) =>
      prev.map((p) =>
        p.id === proof.id
          ? {
              ...p,
              status: "APPROVED",
              approved_by: sessionUser?.id ?? "00000000-0000-0000-0000-000000000002",
              approved_at: nowIso,
            }
          : p
      )
    );
    setProductionOutputs((prev) =>
      prev.map((o) => ({ ...o, is_unlocked: true }))
    );
    setStatusToast(
      `Proof v${proof.version_number} APPROVED. Production output vault is now UNLOCKED.`
    );
  }

  // Request Changes on a Proof Version -> Marks CHANGES_REQUESTED, stages vN+1 PENDING, and locks production_outputs
  async function handleRequestChanges(proof: ProofVersionRow) {
    const trimmedNotes = changeRequestNotes.trim();
    if (!trimmedNotes) {
      setProofActionError(
        "Please enter specific change notes before requesting a proof revision."
      );
      return;
    }

    setIsProcessingProof(true);
    setProofActionError(null);

    const snapshotUrl = handleGenerateProofSnapshot();

    try {
      const response = await fetch(`/api/proofs/${proof.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REQUEST_CHANGES",
          changeNotes: trimmedNotes,
          nextPreviewUrl: snapshotUrl,
        }),
      });

      if (response.ok) {
        const result = await response.json();
        setProofVersions((prev) => {
          const updated = prev.map((p) =>
            p.id === proof.id
              ? result.proofVersion
              : p.status === "APPROVED"
                ? { ...p, status: "CHANGES_REQUESTED" as const, approved_by: null, approved_at: null }
                : p
          );
          return result.nextProofVersion
            ? [...updated, result.nextProofVersion]
            : updated;
        });
        setProductionOutputs((prev) =>
          prev.map((o) => ({ ...o, is_unlocked: false }))
        );
        setChangeRequestNotes("");
        setStatusToast(
          `Revision recorded on Proof v${proof.version_number}. Staged Proof v${result.nextProofVersion?.version_number} [PENDING]. Production outputs are LOCKED.`
        );
        return;
      }
    } catch {
      // Fall through to deterministic state transition for local demo
    } finally {
      setIsProcessingProof(false);
    }

    const maxVer = Math.max(...proofVersions.map((p) => p.version_number));
    const nextVer = maxVer + 1;
    const stagedNext: ProofVersionRow = {
      id: `proof-v${nextVer}-${Date.now()}`,
      order_id: proof.order_id,
      version_number: nextVer,
      preview_url: snapshotUrl,
      status: "PENDING",
      change_notes: `Staged v${nextVer} following revision request on v${proof.version_number}: ${trimmedNotes}`,
      approved_by: null,
      approved_at: null,
      created_at: new Date().toISOString(),
    };

    setProofVersions((prev) => [
      ...prev.map((p) =>
        p.id === proof.id
          ? {
              ...p,
              status: "CHANGES_REQUESTED" as const,
              change_notes: trimmedNotes,
              approved_by: null,
              approved_at: null,
            }
          : p.status === "APPROVED"
            ? {
                ...p,
                status: "CHANGES_REQUESTED" as const,
                approved_by: null,
                approved_at: null,
              }
            : p
      ),
      stagedNext,
    ]);
    setProductionOutputs((prev) =>
      prev.map((o) => ({ ...o, is_unlocked: false }))
    );
    setChangeRequestNotes("");
    setStatusToast(
      `Revision recorded on Proof v${proof.version_number}. Staged Proof v${nextVer} [PENDING]. Production outputs are LOCKED.`
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F2EB] text-[#18181B]">
      {/* Studio Top Telemetry Bar */}
      <div className="border-b border-[#D6D1C7] bg-[#18181B] px-4 py-2.5 text-xs text-[#E4E0D8]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 font-mono">
          <div className="flex items-center gap-3">
            <span className="inline-block h-2 w-2 rounded-full bg-[#EA580C]" />
            <span>
              PRE-PRESS CAD STUDIO // STRICT PRINTABLE-ZONE CLAMPING ENGINE
            </span>
          </div>
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="underline decoration-[#EA580C] underline-offset-4 hover:text-white"
            >
              ← Storefront Configurator
            </Link>
            <Link
              href="/dashboard"
              className="underline decoration-[#71717A] underline-offset-4 hover:text-white"
            >
              Customer Portal
            </Link>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Studio Header */}
        <div className="mb-6 flex flex-col justify-between gap-4 border-b border-[#D6D1C7] pb-5 lg:flex-row lg:items-end">
          <div>
            <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#EA580C]">
              MILESTONE 3 // IN-BROWSER WEB-TO-PRINT DESIGNER &amp; PROOF GATE
            </span>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#18181B] sm:text-3xl">
              {designTitle}
            </h1>
            <p className="mt-1 font-mono text-xs text-[#52525B]">
              Division: <strong>{activeProduct.division}</strong> • Bleed:{" "}
              <strong>{bounds.bleedMm}mm</strong> • Safe Margin:{" "}
              <strong>{bounds.safeMarginMm}mm</strong> • Printable Zone:{" "}
              <strong>
                [{bounds.minXMm}–{bounds.maxXMm}mm × {bounds.minYMm}–
                {bounds.maxYMm}mm]
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleGenerateProofSnapshot()}
              className="inline-flex items-center gap-1.5 border border-[#18181B] bg-white px-3.5 py-2 font-mono text-xs font-bold uppercase text-[#18181B] transition hover:bg-[#E4E0D8]"
            >
              <Eye className="h-3.5 w-3.5 text-[#EA580C]" />
              Generate Proof Snapshot
            </button>
            <button
              type="button"
              disabled={isSavingDesign}
              onClick={() => handleSaveDesignAndStageProof(false)}
              className="inline-flex items-center gap-1.5 border border-[#18181B] bg-[#18181B] px-3.5 py-2 font-mono text-xs font-bold uppercase text-white transition hover:bg-[#27272A]"
            >
              <Save className="h-3.5 w-3.5 text-[#FB923C]" />
              Save Design
            </button>
            <button
              type="button"
              disabled={isSavingDesign}
              onClick={() => handleSaveDesignAndStageProof(true)}
              className="inline-flex items-center gap-1.5 border-2 border-[#18181B] bg-[#EA580C] px-4 py-2 font-mono text-xs font-bold uppercase text-white shadow-[3px_3px_0px_0px_#18181B] transition hover:bg-[#C2410C]"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              Submit New Proof Version (v{proofVersions.length + 1})
            </button>
          </div>
        </div>

        {statusToast && (
          <div
            role="status"
            className="mb-5 flex items-center justify-between border-2 border-[#18181B] bg-[#FAF8F5] px-4 py-3 font-mono text-xs text-[#18181B]"
          >
            <span className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              {statusToast}
            </span>
            {savedDesignId && (
              <span className="bg-[#18181B] px-2 py-0.5 text-[11px] text-white">
                DESIGN ID: {savedDesignId}
              </span>
            )}
          </div>
        )}

        {/* Main 12-Column Designer Workspace */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left 4 Columns: Product Specs, Layer Stack & Inspector Controls */}
          <div className="space-y-5 lg:col-span-4">
            {/* Substrate & Dimension Selector */}
            <div className="border border-[#18181B] bg-[#FAF8F5] p-4">
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#18181B]">
                1. Substrate &amp; Trim Geometry
              </h2>

              <div className="mt-3 space-y-3 font-mono text-xs">
                <div>
                  <label
                    htmlFor="designer-product-select"
                    className="block text-[11px] font-semibold text-[#52525B]"
                  >
                    PRODUCT LINE
                  </label>
                  <select
                    id="designer-product-select"
                    value={activeProduct.id}
                    onChange={(e) => handleProductChange(e.target.value)}
                    className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-2 font-mono text-xs font-bold"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        [{p.division}] {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="designer-trim-w"
                      className="block text-[11px] text-[#52525B]"
                    >
                      TRIM WIDTH ({activeProduct.min_width_mm}–
                      {activeProduct.max_width_mm}mm)
                    </label>
                    <input
                      id="designer-trim-w"
                      type="number"
                      value={widthMm}
                      onChange={(e) =>
                        handleDimensionUpdate(
                          Number(e.target.value) || activeProduct.min_width_mm,
                          heightMm
                        )
                      }
                      className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="designer-trim-h"
                      className="block text-[11px] text-[#52525B]"
                    >
                      TRIM HEIGHT ({activeProduct.min_height_mm}–
                      {activeProduct.max_height_mm}mm)
                    </label>
                    <input
                      id="designer-trim-h"
                      type="number"
                      value={heightMm}
                      onChange={(e) =>
                        handleDimensionUpdate(
                          widthMm,
                          Number(e.target.value) || activeProduct.min_height_mm
                        )
                      }
                      className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Add Text Layer & Upload Artwork (PDF, SVG, AI, PNG) */}
            <div className="border border-[#18181B] bg-[#FAF8F5] p-4">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#18181B]">
                  2. Artwork &amp; Text Layers ({elements.length})
                </h2>
                <button
                  type="button"
                  onClick={handleAddTextLayer}
                  data-testid="add-text-layer-btn"
                  className="inline-flex items-center gap-1 border border-[#18181B] bg-[#18181B] px-2.5 py-1 font-mono text-[11px] font-bold text-white hover:bg-[#27272A]"
                >
                  <Plus className="h-3 w-3 text-[#FB923C]" />
                  Add Text
                </button>
              </div>

              {/* Artwork Upload Dropzone */}
              <div className="mt-3 border border-dashed border-[#18181B] bg-[#F5F2EB] p-3">
                <label
                  htmlFor="artwork-upload-input"
                  className="flex cursor-pointer flex-col items-center justify-center text-center font-mono text-xs"
                >
                  <ImagePlus className="h-5 w-5 text-[#EA580C]" />
                  <span className="mt-1 font-bold text-[#18181B]">
                    Upload Logo / Finished Artwork
                  </span>
                  <span className="mt-0.5 text-[11px] text-[#52525B]">
                    Allowed: {SUPPORTED_ARTWORK_FORMATS.join(", ")} (Max 25 MB)
                  </span>
                  <input
                    id="artwork-upload-input"
                    type="file"
                    accept=".pdf,.svg,.ai,.png,application/pdf,image/svg+xml,application/postscript,image/png"
                    onChange={handleArtworkFileSelect}
                    className="sr-only"
                  />
                </label>
              </div>

              {artworkError && (
                <div
                  role="alert"
                  className="mt-2.5 border border-red-700 bg-red-50 p-2.5 font-mono text-xs text-red-900"
                >
                  <strong>Upload Rejected:</strong> {artworkError}
                </div>
              )}

              {/* Layer List */}
              <div className="mt-3 max-h-44 space-y-1.5 overflow-y-auto">
                {elements.map((el) => {
                  const isSelected = el.id === selectedElementId;
                  return (
                    <div
                      key={el.id}
                      onClick={() => setSelectedElementId(el.id)}
                      className={`flex cursor-pointer items-center justify-between border px-3 py-2 font-mono text-xs transition ${
                        isSelected
                          ? "border-[#18181B] bg-[#18181B] text-white"
                          : "border-[#D6D1C7] bg-white text-[#18181B] hover:border-[#18181B]"
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        {el.kind === "text" ? (
                          <Type className="h-3.5 w-3.5 shrink-0 text-[#FB923C]" />
                        ) : (
                          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
                        )}
                        <span className="truncate font-semibold">
                          {el.kind === "text" ? el.text || el.name : el.name}
                        </span>
                      </div>
                      <span className="ml-2 shrink-0 text-[10px] opacity-75">
                        {el.widthMm}×{el.heightMm}mm
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Layer Parametric Inspector (Clamped in Real Time) */}
            {selectedElement && (
              <div className="border border-[#18181B] bg-[#FAF8F5] p-4">
                <div className="flex items-center justify-between border-b border-[#D6D1C7] pb-2.5">
                  <span className="font-mono text-xs font-bold uppercase text-[#18181B]">
                    3. Layer Inspector ({selectedElement.kind.toUpperCase()})
                  </span>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedLayer}
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-red-700 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>

                <div className="mt-3 space-y-3 font-mono text-xs">
                  {selectedElement.kind === "text" && (
                    <>
                      <div>
                        <label
                          htmlFor="layer-text-content"
                          className="block text-[11px] font-semibold text-[#52525B]"
                        >
                          TEXT CONTENT
                        </label>
                        <input
                          id="layer-text-content"
                          type="text"
                          value={selectedElement.text ?? ""}
                          onChange={(e) =>
                            updateSelectedElement({ text: e.target.value })
                          }
                          className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label
                            htmlFor="layer-font-family"
                            className="block text-[11px] text-[#52525B]"
                          >
                            FONT FAMILY
                          </label>
                          <select
                            id="layer-font-family"
                            value={selectedElement.fontFamily ?? "Inter"}
                            onChange={(e) =>
                              updateSelectedElement({
                                fontFamily: e.target.value,
                              })
                            }
                            className="mt-1 w-full border border-[#18181B] bg-white px-2 py-1.5 font-bold"
                          >
                            {FONT_FAMILIES.map((font) => (
                              <option key={font} value={font}>
                                {font}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="layer-font-size"
                            className="block text-[11px] text-[#52525B]"
                          >
                            FONT SIZE (pt)
                          </label>
                          <input
                            id="layer-font-size"
                            type="number"
                            min={6}
                            max={240}
                            value={selectedElement.fontSizePt ?? 24}
                            onChange={(e) =>
                              updateSelectedElement({
                                fontSizePt: Number(e.target.value) || 12,
                              })
                            }
                            className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                          />
                        </div>
                      </div>

                      <div>
                        <span className="block text-[11px] text-[#52525B]">
                          INK COLOR
                        </span>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {PRESET_COLORS.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Select color ${hex}`}
                              onClick={() =>
                                updateSelectedElement({ colorHex: hex })
                              }
                              style={{ backgroundColor: hex }}
                              className={`h-6 w-6 border ${
                                selectedElement.colorHex === hex
                                  ? "ring-2 ring-[#EA580C] ring-offset-1"
                                  : "border-[#18181B]"
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Position & Size (mm) with Strict Printable-Zone Clamping */}
                  <div className="grid grid-cols-2 gap-2.5 border-t border-[#D6D1C7] pt-3">
                    <div>
                      <label
                        htmlFor="layer-pos-x"
                        className="block text-[11px] text-[#52525B]"
                      >
                        X POS (mm) [{bounds.minXMm}–
                        {Number(
                          (bounds.maxXMm - selectedElement.widthMm).toFixed(1)
                        )}
                        ]
                      </label>
                      <input
                        id="layer-pos-x"
                        type="number"
                        step={0.5}
                        value={selectedElement.xMm}
                        onChange={(e) =>
                          updateSelectedElement({
                            xMm: Number(e.target.value),
                          })
                        }
                        className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="layer-pos-y"
                        className="block text-[11px] text-[#52525B]"
                      >
                        Y POS (mm) [{bounds.minYMm}–
                        {Number(
                          (bounds.maxYMm - selectedElement.heightMm).toFixed(1)
                        )}
                        ]
                      </label>
                      <input
                        id="layer-pos-y"
                        type="number"
                        step={0.5}
                        value={selectedElement.yMm}
                        onChange={(e) =>
                          updateSelectedElement({
                            yMm: Number(e.target.value),
                          })
                        }
                        className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="layer-width-mm"
                        className="block text-[11px] text-[#52525B]"
                      >
                        WIDTH (mm) [Max {bounds.printableWidthMm}]
                      </label>
                      <input
                        id="layer-width-mm"
                        type="number"
                        step={1}
                        value={selectedElement.widthMm}
                        onChange={(e) =>
                          updateSelectedElement({
                            widthMm: Number(e.target.value),
                          })
                        }
                        className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="layer-height-mm"
                        className="block text-[11px] text-[#52525B]"
                      >
                        HEIGHT (mm) [Max {bounds.printableHeightMm}]
                      </label>
                      <input
                        id="layer-height-mm"
                        type="number"
                        step={1}
                        value={selectedElement.heightMm}
                        onChange={(e) =>
                          updateSelectedElement({
                            heightMm: Number(e.target.value),
                          })
                        }
                        className="mt-1 w-full border border-[#18181B] bg-white px-2.5 py-1.5 font-bold"
                      />
                    </div>
                  </div>

                  {/* Rotation Control */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[#52525B]">
                      <label
                        htmlFor="layer-rotation"
                        className="flex items-center gap-1"
                      >
                        <RotateCw className="h-3 w-3 text-[#EA580C]" />
                        ROTATION ({selectedElement.rotationDeg}°)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedElement({ rotationDeg: 0 })
                        }
                        className="text-[#EA580C] underline"
                      >
                        Reset 0°
                      </button>
                    </div>
                    <input
                      id="layer-rotation"
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={selectedElement.rotationDeg}
                      onChange={(e) =>
                        updateSelectedElement({
                          rotationDeg: Number(e.target.value),
                        })
                      }
                      className="mt-1.5 w-full accent-[#EA580C]"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right 8 Columns: Interactive Print Canvas + Proof Versioning & Strict Approval Gate */}
          <div className="space-y-6 lg:col-span-8">
            {/* Interactive SVG Print Canvas with Bleed, Trim & Clamped Printable Zone Guides */}
            <div className="border-2 border-[#18181B] bg-[#18181B] p-4 shadow-[6px_6px_0px_0px_#18181B]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#E4E0D8]">
                <div className="flex items-center gap-4">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 border border-red-500 bg-red-500/30" />
                    Bleed ({bounds.totalWidthMm}×{bounds.totalHeightMm}mm)
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 border border-white bg-white/20" />
                    Trim ({bounds.trimWidthMm}×{bounds.trimHeightMm}mm)
                  </span>
                  <span className="flex items-center gap-1.5 text-emerald-400">
                    <span className="inline-block h-2.5 w-2.5 border border-dashed border-emerald-400 bg-emerald-400/20" />
                    Printable Zone ({bounds.printableWidthMm}×
                    {bounds.printableHeightMm}mm)
                  </span>
                </div>
                <span className="flex items-center gap-1 text-[11px] text-[#FDBA74]">
                  <Move className="h-3.5 w-3.5" />
                  Drag layers on canvas • Auto-clamped to green zone
                </span>
              </div>

              {clampBannerMessage && (
                <div
                  role="status"
                  data-testid="clamp-enforcement-banner"
                  className="mb-3 flex items-center gap-2 border border-[#FB923C] bg-[#EA580C]/20 px-3 py-2 font-mono text-xs text-[#FDBA74]"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#FB923C]" />
                  <span>{clampBannerMessage}</span>
                </div>
              )}

              {/* Scalable Millimeter Coordinate SVG Canvas */}
              <div className="flex min-h-[360px] items-center justify-center bg-[#27272A] p-4 sm:p-6">
                <svg
                  ref={svgCanvasRef}
                  data-testid="designer-svg-canvas"
                  viewBox={`0 0 ${bounds.totalWidthMm} ${bounds.totalHeightMm}`}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerLeave={handleCanvasPointerUp}
                  className="max-h-[420px] w-full max-w-[640px] select-none shadow-2xl"
                  style={{
                    aspectRatio: `${bounds.totalWidthMm} / ${bounds.totalHeightMm}`,
                  }}
                >
                  {/* 1. Full Bleed Background */}
                  <rect
                    x={0}
                    y={0}
                    width={bounds.totalWidthMm}
                    height={bounds.totalHeightMm}
                    fill="#FAF8F5"
                    stroke="#EF4444"
                    strokeWidth={0.8}
                  />

                  {/* 2. Trim Boundary Line */}
                  <rect
                    x={bounds.trimLeftMm}
                    y={bounds.trimTopMm}
                    width={bounds.trimWidthMm}
                    height={bounds.trimHeightMm}
                    fill="none"
                    stroke="#18181B"
                    strokeWidth={0.5}
                  />

                  {/* 3. Strict Printable / Safe Zone Boundary */}
                  <rect
                    x={bounds.minXMm}
                    y={bounds.minYMm}
                    width={bounds.printableWidthMm}
                    height={bounds.printableHeightMm}
                    fill="rgba(16, 185, 129, 0.04)"
                    stroke="#059669"
                    strokeWidth={0.6}
                    strokeDasharray="2.5,1.5"
                  />

                  {/* Optional Product-Specific Die Indicators (Eyelets / Cable-Tie Slots) */}
                  {activeProduct.printable_zone.hole_punch_diameter_mm && (
                    <g fill="#E4E0D8" stroke="#71717A" strokeWidth={0.3}>
                      <circle
                        cx={
                          bounds.trimLeftMm +
                          (activeProduct.printable_zone.hole_offset_mm ?? 10)
                        }
                        cy={
                          bounds.trimTopMm +
                          (activeProduct.printable_zone.hole_offset_mm ?? 10)
                        }
                        r={
                          activeProduct.printable_zone.hole_punch_diameter_mm /
                          2
                        }
                      />
                      <circle
                        cx={
                          bounds.trimLeftMm +
                          bounds.trimWidthMm -
                          (activeProduct.printable_zone.hole_offset_mm ?? 10)
                        }
                        cy={
                          bounds.trimTopMm +
                          (activeProduct.printable_zone.hole_offset_mm ?? 10)
                        }
                        r={
                          activeProduct.printable_zone.hole_punch_diameter_mm /
                          2
                        }
                      />
                    </g>
                  )}

                  {/* 4. Clamped User Text & Artwork Elements */}
                  {elements.map((el) => {
                    const isSelected = el.id === selectedElementId;
                    const cx = el.xMm + el.widthMm / 2;
                    const cy = el.yMm + el.heightMm / 2;
                    const transform =
                      el.rotationDeg !== 0
                        ? `rotate(${el.rotationDeg} ${cx} ${cy})`
                        : undefined;

                    const fontSizeMm = Math.min(
                      el.heightMm * 0.72,
                      ((el.fontSizePt ?? 24) * 25.4) / 72
                    );

                    return (
                      <g
                        key={el.id}
                        transform={transform}
                        onPointerDown={(e) => handleCanvasPointerDown(e, el)}
                        style={{ cursor: "move" }}
                      >
                        <rect
                          x={el.xMm}
                          y={el.yMm}
                          width={el.widthMm}
                          height={el.heightMm}
                          fill={
                            el.kind === "artwork" && !isRenderableArtworkUrl(el.artworkUrl)
                              ? "rgba(234, 88, 12, 0.12)"
                              : "transparent"
                          }
                          stroke={isSelected ? "#EA580C" : "#71717A"}
                          strokeWidth={isSelected ? 0.7 : 0.3}
                          strokeDasharray={isSelected ? undefined : "1.5,1"}
                        />

                        {el.kind === "text" ? (
                          <text
                            x={cx}
                            y={cy + fontSizeMm * 0.34}
                            textAnchor="middle"
                            fontFamily={resolveCanvasFontFamilyCss(el.fontFamily)}
                            style={{
                              fontFamily: resolveCanvasFontFamilyCss(
                                el.fontFamily
                              ),
                            }}
                            fontSize={fontSizeMm}
                            fontWeight={
                              el.fontFamily === "Archivo Black" ? "400" : "700"
                            }
                            fill={el.colorHex ?? "#18181B"}
                          >
                            {el.text}
                          </text>
                        ) : isRenderableArtworkUrl(el.artworkUrl) ? (
                          <image
                            href={el.artworkUrl}
                            x={el.xMm}
                            y={el.yMm}
                            width={el.widthMm}
                            height={el.heightMm}
                            preserveAspectRatio="xMidYMid meet"
                          />
                        ) : (
                          <g>
                            <rect
                              x={el.xMm}
                              y={el.yMm}
                              width={el.widthMm}
                              height={el.heightMm}
                              fill="#F4F1EA"
                              stroke="#18181B"
                              strokeWidth={0.25}
                            />
                            <text
                              x={cx}
                              y={cy - 1.6}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fontFamily="monospace"
                              fontSize={Math.max(
                                2.4,
                                Math.min(el.widthMm, el.heightMm) * 0.14
                              )}
                              fontWeight="bold"
                              fill="#18181B"
                            >
                              [{el.artworkFormat ?? "ART"}] {el.artworkFileName ?? el.name}
                            </text>
                            <text
                              x={cx}
                              y={cy + 3.2}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fontFamily="monospace"
                              fontSize={Math.max(
                                1.8,
                                Math.min(el.widthMm, el.heightMm) * 0.09
                              )}
                              fill="#52525B"
                            >
                              PREVIEW FALLBACK
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Proof Snapshot Preview Drawer (when generated) */}
            {proofSnapshotUrl && (
              <div className="border border-[#18181B] bg-[#FAF8F5] p-4">
                <div className="flex items-center justify-between font-mono text-xs">
                  <span className="font-bold uppercase text-[#18181B]">
                    Generated Preflight Proof Snapshot (Clamped Vector Composite)
                  </span>
                  <a
                    href={proofSnapshotUrl}
                    download={`${activeProduct.slug}-proof-snapshot.svg`}
                    className="inline-flex items-center gap-1 font-bold text-[#EA580C] underline"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Proof Preview SVG
                  </a>
                </div>
              </div>
            )}

            {/* Deliverable 2 & 3: Proof Versioning & Strict Production Approval Gate */}
            <div className="border-2 border-[#18181B] bg-[#FAF8F5] p-5 shadow-[6px_6px_0px_0px_#18181B]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D6D1C7] pb-4">
                <div>
                  <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#EA580C]">
                    04 // DIGITAL PROOF VERSIONING &amp; PRODUCTION APPROVAL GATE
                  </span>
                  <h2 className="mt-0.5 text-lg font-bold text-[#18181B]">
                    Proof History &amp; Press Output Lock
                  </h2>
                </div>

                {/* Live Approval Gate Status Badge */}
                <div
                  data-testid="production-gate-badge"
                  className={`flex items-center gap-2 border-2 px-3 py-1.5 font-mono text-xs font-bold uppercase ${
                    isProductionUnlocked
                      ? "border-emerald-800 bg-emerald-100 text-emerald-950"
                      : "border-amber-800 bg-amber-100 text-amber-950"
                  }`}
                >
                  {isProductionUnlocked ? (
                    <>
                      <Unlock className="h-4 w-4 text-emerald-700" />
                      PRODUCTION OUTPUTS UNLOCKED
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4 text-amber-800" />
                      PRODUCTION OUTPUTS LOCKED (AWAITING PROOF APPROVAL)
                    </>
                  )}
                </div>
              </div>

              {proofActionError && (
                <div
                  role="alert"
                  className="mt-3 border border-red-700 bg-red-50 p-3 font-mono text-xs text-red-900"
                >
                  {proofActionError}
                </div>
              )}

              {/* Proof Versions Timeline */}
              <div className="mt-4 space-y-3">
                {proofVersions.map((pv) => {
                  const isApproved = pv.status === "APPROVED";
                  const isChangesRequested = pv.status === "CHANGES_REQUESTED";

                  return (
                    <div
                      key={pv.id}
                      data-testid={`proof-version-card-v${pv.version_number}`}
                      className="border border-[#D6D1C7] bg-white p-4 font-mono text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="bg-[#18181B] px-2 py-0.5 font-bold text-white">
                            PROOF v{pv.version_number}
                          </span>
                          <span
                            className={`border px-2 py-0.5 font-bold ${
                              isApproved
                                ? "border-emerald-700 bg-emerald-50 text-emerald-800"
                                : isChangesRequested
                                  ? "border-red-700 bg-red-50 text-red-800"
                                  : "border-amber-700 bg-amber-50 text-amber-900"
                            }`}
                          >
                            {pv.status}
                          </span>
                        </div>

                        {pv.status === "PENDING" && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isProcessingProof}
                              onClick={() => handleApproveProof(pv)}
                              data-testid={`approve-proof-v${pv.version_number}`}
                              className="inline-flex items-center gap-1.5 border border-emerald-800 bg-emerald-700 px-3 py-1.5 font-mono text-xs font-bold text-white transition hover:bg-emerald-800"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve Proof v{pv.version_number} &amp; Unlock
                              Production
                            </button>
                          </div>
                        )}
                      </div>

                      {pv.change_notes && (
                        <p className="mt-2 text-[#52525B]">
                          Notes: {pv.change_notes}
                        </p>
                      )}

                      {pv.preview_url && pv.preview_url.startsWith("data:image/") && (
                        <div className="mt-3 border border-[#D6D1C7] bg-[#FAF8F5] p-2">
                          <p className="mb-1.5 text-[10px] font-bold uppercase text-[#71717A]">
                            Proof v{pv.version_number} Visual Snapshot
                          </p>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={pv.preview_url}
                            alt={`Proof v${pv.version_number} snapshot`}
                            className="max-h-48 w-auto border border-[#E4E0D8] bg-white object-contain"
                          />
                        </div>
                      )}

                      {pv.approved_at && (
                        <p className="mt-1 text-[11px] text-emerald-800">
                          Approved at {new Date(pv.approved_at).toLocaleString()}{" "}
                          by {pv.approved_by}
                        </p>
                      )}

                      {/* Request Changes Form for the active PENDING or APPROVED proof */}
                      {(pv.status === "PENDING" || pv.status === "APPROVED") && (
                        <div className="mt-3 flex flex-col gap-2 border-t border-[#E4E0D8] pt-3 sm:flex-row">
                          <input
                            type="text"
                            placeholder={`Enter revision notes for v${pv.version_number} (stages v${proofVersions.length + 1} & locks production)...`}
                            value={changeRequestNotes}
                            onChange={(e) =>
                              setChangeRequestNotes(e.target.value)
                            }
                            className="flex-1 border border-[#D6D1C7] bg-[#F5F2EB] px-3 py-1.5 text-xs text-[#18181B] focus:border-[#18181B] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={isProcessingProof}
                            onClick={() => handleRequestChanges(pv)}
                            data-testid={`request-changes-v${pv.version_number}`}
                            className="inline-flex items-center justify-center gap-1.5 border border-[#18181B] bg-[#F5F2EB] px-3 py-1.5 font-mono text-xs font-bold text-[#18181B] transition hover:bg-[#E4E0D8]"
                          >
                            <RefreshCw className="h-3.5 w-3.5 text-[#EA580C]" />
                            Request Changes (Stage v{proofVersions.length + 1})
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Production Outputs Vault (Strictly Gated by Proof Approval) */}
              <div className="mt-5 border border-[#18181B] bg-[#18181B] p-4 font-mono text-xs text-[#E4E0D8]">
                <div className="flex items-center justify-between border-b border-[#3F3F46] pb-2.5">
                  <span className="flex items-center gap-2 font-bold text-white">
                    <Layers className="h-4 w-4 text-[#FB923C]" />
                    PRESS PRODUCTION OUTPUT VAULT (`production_outputs`)
                  </span>
                  <span className="text-[11px] text-[#A1A1AA]">
                    is_unlocked: {String(isProductionUnlocked)}
                  </span>
                </div>

                {!isProductionUnlocked ? (
                  <div
                    data-testid="production-vault-locked-msg"
                    className="mt-3 flex items-start gap-2.5 border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200"
                  >
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <div className="font-bold uppercase">
                        403 PRODUCTION_LOCKED // Approval Gate Active
                      </div>
                      <p className="mt-1 text-[11px] text-amber-100/90">
                        Press-ready PDF, high-res PNG composite, and variable
                        CSV/ZIP batch bundles are strictly locked while no proof
                        version is in `APPROVED` status. Approve the active proof
                        version above to unlock production downloads.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div
                    data-testid="production-vault-unlocked-files"
                    className="mt-3 space-y-2"
                  >
                    <div className="flex items-center gap-2 text-emerald-400">
                      <ShieldCheck className="h-4 w-4" />
                      <span className="font-bold">
                        Proof Approved — Print-Ready Production Files Unlocked:
                      </span>
                    </div>
                    {productionOutputs.map((out) => (
                      <div
                        key={out.id}
                        className="border border-[#3F3F46] bg-[#27272A] p-3 text-[11px]"
                      >
                        <div className="font-bold text-white">
                          Directory: {out.output_dir_name}
                        </div>
                        <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          <div className="truncate text-[#A7F3D0]">
                            PDF: {out.pdf_path}
                          </div>
                          <div className="truncate text-[#A7F3D0]">
                            PNG: {out.png_path}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
