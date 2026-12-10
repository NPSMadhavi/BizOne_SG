import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Calculator, Package } from "lucide-react";
import type { Asset } from "@shared/schema";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter,
} from "@/components/ui/table";
import {
  ManagementEmptyState,
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  buildDepreciationSchedule,
  formatAssetRegisterId,
  formatSgd,
} from "@/operations-8june/lib/asset-depreciation";
import { resolveAssetImageSrc } from "@/operations-8june/lib/asset-attachments";

export default function AssetDepreciationPage() {
  const search = useSearch();
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const initialId = Number(params.get("assetId") || "") || null;
  const initialYear = Number(params.get("year") || "") || null;
  const [, setLocation] = useLocation();
  const { selectedCompany, isLoading: authLoading } = useAuth();
  const [assetId, setAssetId] = useState<number | null>(initialId);
  const [year, setYear] = useState<number | "all">(initialYear || "all");

  const { data: assets = [], isLoading } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
    enabled: !authLoading && !!selectedCompany,
  });

  const list = useMemo(() => {
    const all = Array.isArray(assets) ? assets : [];
    // Active schedule only — disposed assets stop future depreciation
    return all.filter((a) => {
      const s = String(a.status || "").toLowerCase();
      return s !== "disposed" && s !== "retired";
    });
  }, [assets]);
  const selected = list.find((a) => a.id === assetId) || list[0] || null;

  const schedule = useMemo(
    () => (selected ? buildDepreciationSchedule(selected) : []),
    [selected],
  );

  const yearOptions = useMemo(() => {
    const years = Array.from(new Set(schedule.map((r) => r.year)));
    // Keep the year the user already chose, even if this asset has no schedule yet.
    if (typeof year === "number" && !years.includes(year)) years.push(year);
    years.sort((a, b) => a - b);
    return years;
  }, [schedule, year]);

  const filtered = useMemo(() => {
    if (year === "all") return schedule;
    return schedule.filter((r) => r.year === year);
  }, [schedule, year]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        openingNbv: acc.openingNbv + (Number(r.openingNbv) || 0),
        depreciation: acc.depreciation + (Number(r.depreciation) || 0),
        closingNbv: acc.closingNbv + (Number(r.closingNbv) || 0),
      }),
      { openingNbv: 0, depreciation: 0, closingNbv: 0 }
    );
  }, [filtered]);

  function updateUrl(nextAssetId: number, nextYear: number | "all") {
    const qs = new URLSearchParams();
    qs.set("assetId", String(nextAssetId));
    if (nextYear !== "all") qs.set("year", String(nextYear));
    setLocation(`/assets/depreciation?${qs.toString()}`);
  }

  return (
    <div className="animate-in fade-in duration-300">
      <ManagementPageHeader
        title="Depreciation Schedule"
      />

      <ManagementTableCard>
        <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-sm font-semibold text-[#2563EB]">
              <Calculator className="h-4 w-4" />
              Schedule ({filtered.length})
            </span>
            {selected ? (
              <div className="flex items-center gap-2.5">
                {(() => {
                  const src = resolveAssetImageSrc(
                    selected.id,
                    (selected as any).assetImage ?? (selected as any).asset_image,
                  );
                  return src ? (
                    <img
                      src={src}
                      alt={selected.type || "Asset"}
                      className="h-9 w-9 shrink-0 rounded-md border border-[#E5E7EB] object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#DBEAFE] bg-[#EFF6FF]">
                      <Package className="h-4 w-4 text-[#2563EB]" />
                    </div>
                  );
                })()}
                <span className="text-sm text-[#4B5563]">
                  <span className="font-semibold text-[#1E3A8A]">
                    {selected.type} ({formatAssetRegisterId(selected)})
                  </span>
                  {selected.depreciationMethod
                    ? ` · ${String(selected.depreciationMethod).replace(/\b\w/g, (c) => c.toUpperCase())}`
                    : ""}
                  {selected.usefulLifeYears ? ` · ${selected.usefulLifeYears} yr` : ""}
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              value={selected ? String(selected.id) : undefined}
              onValueChange={(v) => {
                const id = Number(v);
                setAssetId(id);
                updateUrl(id, year);
              }}
            >
              <SelectTrigger className="h-10 w-full min-w-[220px] rounded-xl border border-[#E5E7EB] bg-white sm:w-[260px]">
                <SelectValue placeholder={isLoading ? "Loading..." : "Select asset"} />
              </SelectTrigger>
              <SelectContent>
                {list.map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.type} ({formatAssetRegisterId(a)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={year === "all" ? "all" : String(year)}
              onValueChange={(v) => {
                const next = v === "all" ? "all" : Number(v);
                setYear(next);
                if (selected) updateUrl(selected.id, next);
              }}
              disabled={!selected}
            >
              <SelectTrigger className="h-10 w-full min-w-[140px] rounded-xl border border-[#E5E7EB] bg-white sm:w-[150px]">
                <SelectValue placeholder="Select year" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Years</SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {isLoading || authLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : !selected ? (
          <ManagementEmptyState
            title="No asset selected"
            description="Choose an asset to view its depreciation schedule."
          />
        ) : schedule.length === 0 ? (
          <ManagementEmptyState
            title="Schedule unavailable"
            description="Set Cost, Useful Life, and Depreciation Start Date on the asset to generate the schedule."
          />
        ) : filtered.length === 0 ? (
          <ManagementEmptyState
            title="No periods for this year"
            description="Select another year, or choose All Years."
          />
        ) : (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  {[
                    { label: "Period", align: "left" },
                    { label: "Opening NBV (S$)", align: "right" },
                    { label: "Depreciation (S$)", align: "right" },
                    { label: "Closing NBV (S$)", align: "right" },
                    { label: "Status", align: "left" },
                  ].map((col, index, arr) => (
                    <TableHead
                      key={col.label}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-base font-semibold text-[#1E3A8A]",
                        index === 0 && "rounded-l-xl",
                        index === arr.length - 1 && "rounded-r-xl",
                        col.align === "right" ? "text-right" : "text-left",
                      )}
                    >
                      {col.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => (
                  <TableRow
                    key={row.periodKey}
                    className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">
                      {row.periodLabel}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-base tabular-nums text-[#475569]">
                      {formatSgd(row.openingNbv)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-base tabular-nums text-[#475569]">
                      {formatSgd(row.depreciation)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-base font-medium tabular-nums text-[#111827]">
                      {formatSgd(row.closingNbv)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5">
                      {row.status === "posted" ? (
                        <span className="inline-flex rounded-full bg-[#DEF7EC] px-2.5 py-0.5 text-xs font-medium text-[#057A55]">
                          Posted
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-medium text-[#B45309]">
                          Calculated
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow className="border-t border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#EFF6FF]">
                  <TableCell className="px-4 py-3.5 text-base font-bold text-[#1E3A8A]">Total</TableCell>
                  <TableCell className="px-4 py-3.5 text-right text-base font-bold tabular-nums text-[#1E3A8A]">
                    {formatSgd(totals.openingNbv)}
                  </TableCell>
                  <TableCell className="px-4 py-3.5 text-right text-base font-bold tabular-nums text-[#1E3A8A]">
                    {formatSgd(totals.depreciation)}
                  </TableCell>
                  <TableCell className="px-4 py-3.5 text-right text-base font-bold tabular-nums text-[#1E3A8A]">
                    {formatSgd(totals.closingNbv)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>
    </div>
  );
}
