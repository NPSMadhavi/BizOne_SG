import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { X } from "lucide-react";

interface Props {
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  startAfterDay: number;
  onStartAfterDayChange: (value: number) => void;
  emails: string[];
  onEmailsChange: (value: string[]) => void;
}

export function VendorInvoicePaymentReminders({
  enabled,
  onEnabledChange,
  startAfterDay,
  onStartAfterDayChange,
  emails,
  onEmailsChange,
}: Props) {
  const [draft, setDraft] = useState("");

  function addEmail() {
    const next = draft.trim();
    if (!next || !next.includes("@")) return;
    if (emails.some((email) => email.toLowerCase() === next.toLowerCase())) {
      setDraft("");
      return;
    }
    onEmailsChange([...emails, next]);
    setDraft("");
  }

  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium">Payment reminders</p>
          <p className="text-xs text-muted-foreground">Daily reminders begin after the selected day.</p>
        </div>
        <Switch checked={enabled} onCheckedChange={onEnabledChange} />
      </div>
      {enabled && (
        <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
          <div className="space-y-1.5">
            <Label>Remind after (days)</Label>
            <Input
              type="number"
              min={0}
              value={startAfterDay}
              onChange={(e) => {
                const n = Number(e.target.value);
                onStartAfterDayChange(Number.isFinite(n) ? Math.max(0, n) : 0);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Additional email addresses</Label>
            <div className="flex gap-2">
              <Input
                type="email"
                value={draft}
                placeholder="name@company.com"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addEmail();
                  }
                }}
              />
              <Button type="button" variant="outline" className="shrink-0" onClick={addEmail}>
                Add email
              </Button>
            </div>
            {emails.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {emails.map((email) => (
                  <span key={email} className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 text-xs">
                    {email}
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => onEmailsChange(emails.filter((item) => item !== email))}
                      aria-label={`Remove ${email}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
