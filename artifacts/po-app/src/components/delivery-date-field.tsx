import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { cn } from "@/lib/utils";
import { addDays, addWeeks, format } from "date-fns";

const QUICK_OPTIONS = [
  { label: "1 Week", getValue: () => format(addWeeks(new Date(), 1), "dd/MM/yyyy") },
  { label: "2 Weeks", getValue: () => format(addWeeks(new Date(), 2), "dd/MM/yyyy") },
  { label: "1 Month", getValue: () => format(addDays(new Date(), 30), "dd/MM/yyyy") },
  { label: "ETA TBC", getValue: () => "ETA TBC" },
] as const;

interface DeliveryDateFieldProps {
  value?: string;
  onChange: (val: string) => void;
  /** When false, hides the "or" custom text input (date picker + select only). */
  allowCustomText?: boolean;
  /** Keep the select and calendar on one line. */
  nowrap?: boolean;
  /** Two equal columns (select | date) for one-row form grids. */
  compact?: boolean;
}

export function DeliveryDateField({
  value = "",
  onChange,
  allowCustomText = true,
  nowrap = false,
  compact = false,
}: DeliveryDateFieldProps) {
  const isDateString = /^\d{4}-\d{2}-\d{2}$/.test(value || "");

  const nativeToDisplay = (v: string) => {
    if (!v) return "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const [y, m, d] = v.split("-");
      return `${d}/${m}/${y}`;
    }
    return v;
  };

  const displayToNative = (v: string) => {
    const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    return v;
  };

  const displayValue = nativeToDisplay(value);
  const activeQuick = QUICK_OPTIONS.find(
    (opt) => displayValue === opt.getValue() || value === opt.getValue(),
  );

  const quickSelect = (
    <Select
      value={activeQuick?.label ?? ""}
      onValueChange={(label) => {
        const opt = QUICK_OPTIONS.find((o) => o.label === label);
        if (!opt) return;
        const optVal = opt.getValue();
        onChange(displayToNative(optVal) || optVal);
      }}
    >
      <SelectTrigger
        className={cn(
          "h-11 rounded-xl border border-[#E2E8F0] bg-white text-[14px] text-[#0F172A] shadow-none data-[placeholder]:text-[#94A3B8]",
          "focus:border-[#2B7BE8] focus:ring-1 focus:ring-[#3B82F6]/25",
          "data-[state=open]:border-[#2B7BE8] data-[state=open]:ring-1 data-[state=open]:ring-[#3B82F6]/25",
          compact || nowrap ? "w-full min-w-0" : "w-[11rem] shrink-0",
        )}
      >
        <SelectValue placeholder="Select" />
      </SelectTrigger>
      <SelectContent>
        {QUICK_OPTIONS.map((opt) => (
          <SelectItem key={opt.label} value={opt.label}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const datePicker = (
    <SyncBridgeDatePicker
      value={isDateString ? value : ""}
      onChange={onChange}
      placeholder="DD/MM/YYYY"
    />
  );

  if (compact) {
    return (
      <div className="grid min-w-0 grid-cols-2 gap-2">
        {quickSelect}
        {datePicker}
      </div>
    );
  }

  return (
    <div className={nowrap ? "flex flex-nowrap items-center gap-2" : "flex flex-wrap items-center gap-2"}>
      {quickSelect}
      <div className={allowCustomText ? "flex min-w-[12rem] flex-1 gap-2 items-center" : "min-w-0 flex-1"}>
        <div className={allowCustomText ? "min-w-0 flex-1" : "w-full"}>
          {datePicker}
        </div>
        {allowCustomText && (
          <>
            <span className="shrink-0 text-xs text-[#94A3B8]">or</span>
            <Input
              placeholder="Custom text (e.g. Q2 2026)"
              value={isDateString ? "" : (value || "")}
              onChange={(e) => onChange(e.target.value)}
              className="flex-1"
            />
          </>
        )}
      </div>
    </div>
  );
}
