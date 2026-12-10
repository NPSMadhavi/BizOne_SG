import { Search, Mail } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmailSendDialog } from "@/components/email-send-dialog";

export async function markDocsSent(apiPath: string, ids: number[], recipients: string[]) {
  await Promise.all(ids.map(id =>
    fetch(`/api/${apiPath}/${id}/mark-sent`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sentTo: recipients }),
    })
  ));
}

export async function fetchDocJson(apiPath: string, id: number) {
  const res = await fetch(`/api/${apiPath}/${id}`, { credentials: "include" });
  if (!res.ok) throw new Error(`Failed to load document ${id}`);
  return res.json();
}

export function BulkEmailBar({
  searchTerm,
  onSearchChange,
  searchPlaceholder,
  partyLabel,
  partyFilter,
  partyNames,
  onPartyChange,
  selectedCount,
  onSend,
}: {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  partyLabel: "Vendor" | "Customer";
  partyFilter: string;
  partyNames: string[];
  onPartyChange: (value: string) => void;
  selectedCount: number;
  onSend: () => void;
}) {
  const allLabel = partyLabel === "Vendor" ? "All vendors" : "All customers";
  const sendButtonStyle = {
    backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
    backgroundColor: "#2B7BE8",
    borderColor: "transparent",
  } as const;
  return (
    <Card className="flex flex-col gap-3 rounded-xl border border-[#E8EDF5] p-4 shadow-sm sm:flex-row sm:items-center">
      <div className="relative max-w-md flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder={searchPlaceholder}
          className="h-10 rounded-xl pl-9"
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>
      <Select value={partyFilter} onValueChange={onPartyChange}>
        <SelectTrigger className="h-10 w-full rounded-xl sm:w-[220px]">
          <SelectValue placeholder={`${partyLabel} filter`} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {partyNames.map(name => (
            <SelectItem key={name} value={name}>{name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        className="h-10 gap-2 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
        style={sendButtonStyle}
        disabled={selectedCount === 0}
        onClick={onSend}
      >
        <Mail className="h-4 w-4" />
        {selectedCount > 0 ? `Send Email (${selectedCount})` : "Send Email"}
      </Button>
    </Card>
  );
}

export function BulkSelectHeader({
  allSelected,
  someSelected,
  disabled,
  onToggle,
  label,
}: {
  allSelected: boolean;
  someSelected: boolean;
  disabled?: boolean;
  onToggle: (checked: boolean | "indeterminate") => void;
  label: string;
}) {
  return (
    <th className="h-12 w-10 rounded-l-xl border-0 bg-[#E8F0FE] px-4">
      <Checkbox
        checked={allSelected ? true : someSelected ? "indeterminate" : false}
        onCheckedChange={onToggle}
        disabled={disabled}
        aria-label={label}
      />
    </th>
  );
}

export function BulkSelectCell({
  checked,
  disabled,
  onToggle,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onToggle: (checked: boolean | "indeterminate") => void;
  label: string;
}) {
  return (
    <td className="px-4 py-4" onClick={e => e.stopPropagation()}>
      <Checkbox checked={checked} disabled={disabled} onCheckedChange={onToggle} aria-label={label} />
    </td>
  );
}

export function ListBulkEmailDialog({
  open,
  onOpenChange,
  companyName,
  partyName,
  contactName,
  email,
  docLabel,
  numbers,
  extraFilenames = [],
  generateAttachments,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyName: string;
  partyName: string;
  contactName?: string;
  email?: string;
  docLabel: string;
  numbers: string[];
  extraFilenames?: string[];
  generateAttachments: () => Promise<{ filename: string; content: string }[]>;
  onSuccess: (recipients: string[]) => Promise<void> | void;
}) {
  const count = numbers.length;
  const plural = count === 1 ? docLabel.replace(/s$/, "") : docLabel;
  const listed = [...numbers, ...extraFilenames.map((name) => name.replace(/\.pdf$/i, ""))];
  if (!open) return null;
  return (
    <EmailSendDialog
      hideTrigger
      open={open}
      onOpenChange={onOpenChange}
      defaultTo={email || ""}
      defaultSubject={`${docLabel} for ${partyName} (${count}) | ${companyName}`}
      defaultBody={`Dear ${contactName || "Sir/Madam"},\n\nPlease find attached the following for ${partyName}:\n${listed.map(n => `• ${n}`).join("\n")}\n\nThank you.`}
      pdfFilenames={[...numbers.map(n => `${n}.pdf`), ...extraFilenames]}
      generateAttachments={generateAttachments}
      onSuccess={onSuccess}
      docInfo={{
        docType: plural,
        docNumber: numbers.join(", "),
        customerName: partyName,
        companyName,
        items: numbers.map(n => ({ description: n })),
        currency: "SGD",
        totalAmount: 0,
      }}
    />
  );
}
