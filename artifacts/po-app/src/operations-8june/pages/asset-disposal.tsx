import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Asset } from "@shared/schema";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { DatePicker } from "@/operations-8june/components/ui/date-picker";
import {
  Trash2, Package, FileText, TrendingDown, TrendingUp, CheckCircle2, X, Info, Loader2,
  Pencil, List, Save, Calculator, Clock, Check,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveAssetImageSrc } from "@/operations-8june/lib/asset-attachments";
import {
  buildDepreciationSchedule,
  calcAssetBookValues,
  formatAssetRegisterId,
  formatSgd,
} from "@/operations-8june/lib/asset-depreciation";
import { apiRequest, parseApiResponse } from "@/operations-8june/lib/queryClient";

const DISPOSAL_TYPES = [
  { value: "sale", label: "Sale" },
  { value: "scrap", label: "Scrap" },
  { value: "write_off", label: "Write-off" },
  { value: "donation", label: "Donation" },
] as const;

function money(n: number) {
  const abs = Math.abs(n);
  const formatted = new Intl.NumberFormat("en-SG", {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `S$ ${formatted}`;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function todayDate() {
  return new Date();
}

function toIsoDate(d: Date | undefined) {
  if (!d || Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function AssetDisposalPage() {
  const search = useSearch();
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const initialId = Number(params.get("assetId") || "") || null;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany, isLoading: authLoading } = useAuth();

  const [assetId, setAssetId] = useState<number | null>(initialId);
  const [disposalDate, setDisposalDate] = useState<Date | undefined>(todayDate);
  const [disposalType, setDisposalType] = useState("sale");
  const [saleAmount, setSaleAmount] = useState("");
  const [remarks, setRemarks] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [saleEdited, setSaleEdited] = useState(false);

  const { data: assets = [], isLoading } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
    enabled: !authLoading && !!selectedCompany,
  });

  const activeAssets = useMemo(() => {
    const list = Array.isArray(assets) ? assets : [];
    return list.filter((a) => {
      const s = String(a.status || "").toLowerCase();
      return s !== "retired" && s !== "disposed";
    });
  }, [assets]);

  const disposedAssets = useMemo(() => {
    const list = Array.isArray(assets) ? assets : [];
    return list.filter((a) => {
      const s = String(a.status || "").toLowerCase();
      return s === "retired" || s === "disposed";
    });
  }, [assets]);

  const selected = useMemo(() => {
    if (assetId != null) {
      return activeAssets.find((a) => a.id === assetId) || activeAssets[0] || null;
    }
    return activeAssets[0] || null;
  }, [activeAssets, assetId]);

  const asOf = disposalDate && !Number.isNaN(disposalDate.getTime()) ? disposalDate : new Date();

  const books = useMemo(
    () => (selected ? calcAssetBookValues(selected, asOf) : null),
    [selected, asOf],
  );

  useEffect(() => {
    if (!books || saleEdited) return;
    setSaleAmount(books.nbv > 0 ? books.nbv.toFixed(2) : "");
  }, [books, selected?.id, saleEdited]);

  const schedule = useMemo(
    () => (selected ? buildDepreciationSchedule(selected, asOf) : []),
    [selected, asOf],
  );

  const yearHistory = useMemo(() => {
    const byYear = new Map<number, { depreciation: number; bookValue: number }>();
    for (const row of schedule) {
      const prev = byYear.get(row.year) || { depreciation: 0, bookValue: 0 };
      prev.depreciation = round2(prev.depreciation + row.depreciation);
      prev.bookValue = row.closingNbv;
      byYear.set(row.year, prev);
    }
    return Array.from(byYear.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([year, v], idx) => ({
        label: `Year ${idx + 1}`,
        year,
        depreciation: v.depreciation,
        bookValue: round2(v.bookValue + (books?.residual || 0)),
      }));
  }, [schedule, books?.residual]);

  const sale = Math.max(0, parseFloat(saleAmount) || 0);
  const cost = books?.cost || 0;
  const accDep = books?.accDep || 0;
  const nbv = books?.nbv || 0;
  const gainLoss = round2(sale - nbv);
  const isGain = gainLoss >= 0;
  const gainLossAbs = Math.abs(gainLoss);

  const journalLines = useMemo(() => {
    const lines: { account: string; debit: number; credit: number }[] = [];
    if (sale > 0) lines.push({ account: "Bank", debit: sale, credit: 0 });
    if (accDep > 0) lines.push({ account: "Accumulated Depreciation", debit: accDep, credit: 0 });
    if (!isGain && gainLossAbs > 0) {
      lines.push({ account: "Loss on Disposal", debit: gainLossAbs, credit: 0 });
    }
    if (isGain && gainLossAbs > 0) {
      lines.push({ account: "Gain on Disposal", debit: 0, credit: gainLossAbs });
    }
    const assetLabel = selected
      ? `Fixed Asset – ${selected.type || "Asset"}`
      : "Fixed Asset";
    if (cost > 0) lines.push({ account: assetLabel, debit: 0, credit: cost });
    return lines;
  }, [sale, accDep, isGain, gainLossAbs, cost, selected]);

  const journalTotals = useMemo(() => {
    return journalLines.reduce(
      (acc, l) => ({ debit: round2(acc.debit + l.debit), credit: round2(acc.credit + l.credit) }),
      { debit: 0, credit: 0 },
    );
  }, [journalLines]);

  const usefulLifeLabel = useMemo(() => {
    if (!selected) return "—";
    const life = Number(selected.usefulLifeYears) || 0;
    const unit = String((selected as any).usefulLifeUnit || "Years");
    if (!life) return "—";
    return `${life} ${unit}`;
  }, [selected]);

  const methodLabel = useMemo(() => {
    const m = String(selected?.depreciationMethod || "Straight Line");
    return m.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }, [selected?.depreciationMethod]);

  const imageSrc = selected
    ? resolveAssetImageSrc(selected.id, (selected as any).assetImage ?? (selected as any).asset_image)
    : "";

  const postMutation = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error("Select an asset to dispose.");
      if (!disposalDate) throw new Error("Disposal date is required.");
      if (!disposalType) throw new Error("Disposal type is required.");
      if (disposalType === "sale" && sale <= 0) throw new Error("Sale amount is required for a sale.");

      const noteParts = [
        `Disposed on ${toIsoDate(disposalDate)}`,
        `Type: ${DISPOSAL_TYPES.find((t) => t.value === disposalType)?.label || disposalType}`,
        sale > 0 ? `Sale amount: ${money(sale)}` : null,
        `NBV: ${money(nbv)}`,
        `Acc. Dep: ${money(accDep)}`,
        `${isGain ? "Gain" : "Loss"}: ${money(gainLossAbs)}`,
        remarks.trim() ? `Remarks: ${remarks.trim()}` : null,
      ].filter(Boolean);

      const res = await apiRequest("PUT", `/api/assets/${selected.id}`, {
        status: "retired",
        description: noteParts.join(" · "),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to post disposal");
      return parseApiResponse(json);
    },
    onSuccess: () => {
      toast({
        title: "Disposal posted",
        description: `${selected?.type || "Asset"} has been removed from the Fixed Asset Register.`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/assets"] });
      setSaleAmount("");
      setRemarks("");
      setAssetId(null);
    },
    onError: (err: Error) => {
      toast({ title: "Disposal failed", description: err.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-5 animate-in fade-in duration-300 pb-16">
      {/* Page header */}
      <div className="flex flex-wrap items-center justify-between gap-4 py-1">
        <h1 className="text-2xl font-bold tracking-tight text-[#1E3A8A]">
          Fixed Asset Disposal
        </h1>
        <Select
          value={selected ? String(selected.id) : undefined}
          onValueChange={(v) => {
            setAssetId(Number(v));
            setSaleEdited(false);
            setLocation(`/assets/disposal?assetId=${v}`);
          }}
        >
          <SelectTrigger className="w-[260px] h-10 rounded-[12px] border-2 border-[#2563EB] bg-[#EEF4FE] text-sm font-semibold text-[#1E3A8A] shadow-[0_0_0_3px_rgba(37,99,235,0.18)] hover:bg-[#E4EDFD] focus:ring-2 focus:ring-[#2563EB]">
            <SelectValue placeholder="Select asset to dispose" />
          </SelectTrigger>
          <SelectContent>
            {activeAssets.map((a) => (
              <SelectItem key={a.id} value={String(a.id)}>
                {a.type} – {formatAssetRegisterId(a)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Asset Details — exact 5-column card */}
      <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm">
        <div className="flex items-center gap-2 bg-[#EEF4FE] px-5 py-3 border-b border-[#E2E8F0]">
          <Package className="h-4 w-4 text-[#2563EB]" />
          <h2 className="text-sm font-bold text-[#2563EB]">Asset Details</h2>
        </div>

        {!selected ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Please select an asset to dispose from the dropdown above.
          </div>
        ) : (
          <div className="grid grid-cols-1 divide-y divide-[#E5E7EB] lg:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))] lg:divide-y-0 lg:divide-x">
            {/* Col 1 — identity */}
            <div className="flex items-center gap-3.5 px-6 py-5 min-w-0">
              <div className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#EEF4FE] border border-[#DCE6FA] text-[#2563EB] shrink-0">
                <Package className="h-6 w-6 text-[#2563EB]" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[16px] font-bold text-[#0F172A] truncate block">
                  {selected.type} – {formatAssetRegisterId(selected)}
                </span>
                <p className="mt-0.5 text-xs text-[#64748B] truncate">{selected.category || "Office Equipment"}</p>
                <div className="mt-1.5">
                  <span className="inline-flex items-center rounded-full bg-[#EAF8EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1E8E3E] whitespace-nowrap">
                    Active Asset
                  </span>
                </div>
              </div>
            </div>

            {/* Cols 2–5 — metrics */}
            <div className="flex flex-col justify-center px-6 py-5">
              <p className="text-xs text-[#64748B]">Purchase Cost</p>
              <p className="mt-1 text-[16px] font-bold text-[#0F172A]">{money(cost)}</p>
            </div>
            <div className="flex flex-col justify-center px-6 py-5">
              <p className="text-xs text-[#64748B]">Useful Life</p>
              <p className="mt-1 text-[16px] font-bold text-[#0F172A]">{usefulLifeLabel}</p>
            </div>
            <div className="flex flex-col justify-center px-6 py-5">
              <p className="text-xs text-[#64748B]">Residual Value</p>
              <p className="mt-1 text-[16px] font-bold text-[#0F172A]">{money(books?.residual || 0)}</p>
            </div>
            <div className="flex flex-col justify-center px-6 py-5">
              <p className="text-xs text-[#64748B]">Depreciation Method</p>
              <p className="mt-1 text-[16px] font-bold text-[#0F172A]">{methodLabel}</p>
            </div>
          </div>
        )}
      </section>

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Disposal Information Card */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <Pencil className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Disposal Information</h2>
          </div>
          <div className="p-5 space-y-4 flex-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A] flex items-center gap-1">
                  Disposal Date <span className="text-red-500">*</span>
                </Label>
                <DatePicker
                  date={disposalDate}
                  setDate={(d) => setDisposalDate(d || undefined)}
                  className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827] shadow-none hover:bg-[#F4F7FC] w-full"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A] flex items-center gap-1">
                  Disposal Type <span className="text-red-500">*</span>
                </Label>
                <Select value={disposalType} onValueChange={setDisposalType}>
                  <SelectTrigger className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DISPOSAL_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A] flex items-center gap-1">
                  Sale Amount (S$) <span className="text-red-500">*</span>
                </Label>
                <Input
                  inputMode="decimal"
                  className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827] placeholder:!text-[#8598B2]"
                  value={saleAmount}
                  onChange={(e) => {
                    setSaleEdited(true);
                    setSaleAmount(e.target.value.replace(/[^0-9.]/g, ""));
                  }}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A]">
                  Remarks <span className="text-[#8598B2] font-normal">(Optional)</span>
                </Label>
                <Input
                  className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827] placeholder:!text-[#8598B2]"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. Sold to ABC Trading Co."
                />
              </div>
            </div>
          </div>
        </section>

        {/* Journal Entries Preview */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <List className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Journal Entries Preview</h2>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-white">
                  <th className="px-5 py-3 text-left font-bold text-[#0F172A]">Account</th>
                  <th className="px-5 py-3 text-right font-bold text-[#0F172A]">Debit (S$)</th>
                  <th className="px-5 py-3 text-right font-bold text-[#0F172A]">Credit (S$)</th>
                </tr>
              </thead>
              <tbody>
                {journalLines.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center text-[#94A3B8]">
                      Select an asset to preview journal entries.
                    </td>
                  </tr>
                ) : (
                  journalLines.map((line) => (
                    <tr key={line.account} className="border-b border-[#F1F5F9]">
                      <td className="px-5 py-3 font-medium text-[#0F172A]">{line.account}</td>
                      <td className="px-5 py-3 text-right tabular-nums text-[#0F172A]">
                        {line.debit > 0 ? formatSgd(line.debit).replace(/^S\$\s*/, "") : "—"}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-[#0F172A]">
                        {line.credit > 0 ? formatSgd(line.credit).replace(/^S\$\s*/, "") : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {journalLines.length > 0 && (
                <tfoot>
                  <tr className="border-t border-[#E2E8F0] bg-white font-bold">
                    <td className="px-5 py-3 font-bold text-[#0F172A]">Total</td>
                    <td className="px-5 py-3 text-right font-bold tabular-nums text-[#0F172A]">
                      {formatSgd(journalTotals.debit).replace(/^S\$\s*/, "")}
                    </td>
                    <td className="px-5 py-3 text-right font-bold tabular-nums text-[#0F172A]">
                      {formatSgd(journalTotals.credit).replace(/^S\$\s*/, "")}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      </div>

      {/* Bottom 2-column layout: Calculation Summary + Depreciation History */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Calculation Summary Card */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <Calculator className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Calculation Summary</h2>
          </div>
          <div className="p-5 space-y-3.5 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#64748B]">Accumulated Depreciation (till date)</span>
                <span className="font-bold tabular-nums text-[#0F172A]">{money(accDep)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#64748B]">Net Book Value</span>
                <span className="font-bold tabular-nums text-[#0F172A]">{money(nbv)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#64748B]">Sale Amount</span>
                <span className="font-bold tabular-nums text-[#0F172A]">{money(sale)}</span>
              </div>
            </div>

            {/* Loss / Gain / Break Even Banner */}
            <div
              className={cn(
                "flex items-center justify-between rounded-[12px] p-4 mt-2 w-full",
                gainLoss > 0
                  ? "bg-[#DCFCE7] text-[#16A34A]"
                  : "bg-[#FEE4E2] text-[#DC2626]"
              )}
            >
              <span className="text-sm font-bold">
                {gainLoss > 0 ? "Gain on Disposal" : "Loss on Disposal"}
              </span>
              <span className="text-base font-bold tabular-nums">
                {money(gainLossAbs || 0)}
              </span>
            </div>
          </div>
        </section>

        {/* Depreciation History (for reference) */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <Clock className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Depreciation History (for reference)</h2>
          </div>
          <div className="overflow-x-auto flex-1 max-h-[220px]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-white">
                  <th className="px-5 py-2.5 text-left font-semibold text-[#64748B]">Year</th>
                  <th className="px-5 py-2.5 text-center font-semibold text-[#64748B]">Depreciation</th>
                  <th className="px-5 py-2.5 text-right font-semibold text-[#64748B]">Book Value</th>
                </tr>
              </thead>
              <tbody>
                {yearHistory.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-6 text-center text-[#94A3B8]">
                      No depreciation history yet.
                    </td>
                  </tr>
                ) : (
                  yearHistory.map((row) => (
                    <tr key={row.year} className="border-b border-[#F1F5F9]">
                      <td className="px-5 py-2 text-[#0F172A] font-medium">{row.label}</td>
                      <td className="px-5 py-2 text-center tabular-nums text-[#0F172A]">{money(row.depreciation)}</td>
                      <td className="px-5 py-2 text-right tabular-nums text-[#0F172A]">{money(row.bookValue)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center justify-end gap-3 pt-2">
        <Button
          type="button"
          variant="outline"
          className="rounded-[12px] border border-[#DCE4F2] bg-white text-[#334155] hover:bg-[#F8FAFC] h-11 px-6 font-semibold shadow-none flex items-center gap-2"
          onClick={() => setLocation("/assets")}
        >
          <X className="h-4 w-4" />
          Cancel
        </Button>
        <Button
          type="button"
          className="rounded-[12px] bg-[#1E56C9] hover:bg-[#1A4BB0] text-white h-11 px-6 font-semibold shadow-md flex items-center justify-center min-w-[100px]"
          disabled={!selected || postMutation.isPending}
          onClick={() => postMutation.mutate()}
        >
          {postMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
              Saving...
            </>
          ) : (
            "Save"
          )}
        </Button>
      </div>
    </div>
  );
}
