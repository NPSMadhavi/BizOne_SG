import { useMemo, useRef, useState } from "react";
import { recordVisibleInWorkingYear } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronDown,
  Download,
  Edit2,
  Eye,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
  ManagementSearchBar,
  managementExportButtonClass,
  managementCreateButtonClass,
  managementCreateButtonStyle,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  ModalCancelButton,
  ModalSaveButton,
} from "@/operations-8june/components/forms/FormModalShell";
import {
  EntityViewDialog,
  EntityViewField,
  EntityViewFieldGrid,
} from "@/operations-8june/components/ui/entity-view-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { useVedaActions } from "@/hooks/useVedaActions";
import { usePagination } from "@/hooks/use-pagination";
import { StringDatePicker } from "@/operations-8june/components/ui/date-picker";
import { apiRequest } from "@/operations-8june/lib/queryClient";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import { format } from "date-fns";

type Ir8aEmployer = {
  id: number;
  employerName: string;
  uen: string;
  address: string;
  signatoryName: string;
  designation: string;
  declarationDate?: string | null;
  signature?: string | null;
  createdAt?: string | null;
};

type EmployerForm = {
  employerName: string;
  uen: string;
  address: string;
  signatoryName: string;
  designation: string;
  declarationDate: string;
  signature: string;
};

function todayInput() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatDisplayDate(value?: string | null) {
  if (!value) return "—";
  const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function emptyForm(company?: { name?: string; registrationNo?: string; address?: string } | null): EmployerForm {
  return {
    employerName: company?.name?.trim() || "",
    uen: company?.registrationNo?.trim() || "",
    address: company?.address?.trim() || "",
    signatoryName: "",
    designation: "",
    declarationDate: todayInput(),
    signature: "",
  };
}

function FieldLabel({ children }: { children: string }) {
  return (
    <label className="mb-1.5 block text-sm font-semibold text-[#1E3A8A]">
      {children} <span className="text-[#EF4444]">*</span>
    </label>
  );
}

function SignatureUpload({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result || ""));
    reader.readAsDataURL(file);
  }

  return (
    <div>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={onFile} />
      <button
        type="button"
        className="flex h-24 w-full items-center justify-center rounded-[12px] border border-dashed border-[#CBD5E1] bg-[#F4F7FC] px-3 transition-colors hover:border-[#2563EB]"
        onClick={() => inputRef.current?.click()}
      >
        {value ? (
          <img src={value} alt="Uploaded signature" className="max-h-20 max-w-full object-contain" />
        ) : (
          <span className="text-sm font-medium text-[#8598B2]">Click to upload signature</span>
        )}
      </button>
      {value ? (
        <button
          type="button"
          className="mt-2 text-xs font-semibold text-[#2563EB] hover:underline"
          onClick={() => onChange("")}
        >
          Remove signature
        </button>
      ) : null}
    </div>
  );
}

export default function Ir8aEmployersPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<EmployerForm>(() => emptyForm(null));
  const [searchTerm, setSearchTerm] = useState("");
  const [viewEmployer, setViewEmployer] = useState<Ir8aEmployer | null>(null);

  const { data: employers = [], isLoading } = useQuery<Ir8aEmployer[]>({
    queryKey: ["/api/ir8a/employers"],
  });
  const workingYear = useWorkingYearBounds();
  const visibleEmployers = useMemo(
    () => employers.filter((employer) => recordVisibleInWorkingYear(employer.createdAt, workingYear)),
    [employers, workingYear],
  );

  const filteredEmployers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return visibleEmployers;
    return visibleEmployers.filter((emp) =>
      [
        emp.employerName,
        emp.uen,
        emp.address,
        emp.signatoryName,
        emp.designation,
      ].some((val) => String(val || "").toLowerCase().includes(q)),
    );
  }, [visibleEmployers, searchTerm]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredEmployers, 10);

  const createMutation = useMutation({
    mutationFn: async (payload: EmployerForm) => {
      const response = await apiRequest("POST", "/api/ir8a/employers", payload);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ir8a/employers"] });
      toast({ title: "Employer created successfully" });
      closeForm();
    },
    onError: (error: Error) => {
      toast({ title: "Could not save employer", description: error.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: number; payload: EmployerForm }) => {
      const response = await apiRequest("PUT", `/api/ir8a/employers/${id}`, payload);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ir8a/employers"] });
      toast({ title: "Employer updated successfully" });
      closeForm();
    },
    onError: (error: Error) => {
      toast({ title: "Could not update employer", description: error.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/ir8a/employers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ir8a/employers"] });
      toast({ title: "Employer removed successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Could not remove employer", description: error.message, variant: "destructive" });
    },
  });

  // Veda: open one employer's view or edit dialog (false = list still loading, try again).
  const employerById = (id: number) => (isLoading ? undefined : employers.find((e) => e.id === id) ?? null);
  useVedaActions({
    viewEmployer: (id) => {
      const employer = employerById(id);
      if (employer === undefined) return false;
      if (employer) setViewEmployer(employer);
      return true;
    },
    editEmployer: (id) => {
      const employer = employerById(id);
      if (employer === undefined) return false;
      if (employer) openEdit(employer);
      return true;
    },
  });

  function openForm() {
    setEditingId(null);
    setForm(emptyForm(selectedCompany));
    setShowForm(true);
  }

  function openEdit(employer: Ir8aEmployer) {
    setEditingId(employer.id);
    setForm({
      employerName: employer.employerName || "",
      uen: employer.uen || "",
      address: employer.address || "",
      signatoryName: employer.signatoryName || "",
      designation: employer.designation || "",
      declarationDate: employer.declarationDate
        ? employer.declarationDate.slice(0, 10)
        : todayInput(),
      signature: employer.signature || "",
    });
    setShowForm(true);
  }

  function closeForm() {
    setEditingId(null);
    setShowForm(false);
  }

  function update(field: keyof EmployerForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function save() {
    const missing = [
      !form.employerName.trim() && "Employer Name",
      !form.uen.trim() && "UEN / Tax Reference No.",
      !form.address.trim() && "Address",
      !form.signatoryName.trim() && "Signatory Name",
      !form.designation.trim() && "Designation",
      !form.declarationDate && "Declaration Date",
      !form.signature && "Signature",
    ].filter(Boolean);
    if (missing.length) {
      toast({ title: "Fill required fields", description: missing.join(", "), variant: "destructive" });
      return;
    }
    const payload = {
      ...form,
      employerName: form.employerName.trim(),
      uen: form.uen.trim(),
      address: form.address.trim(),
      signatoryName: form.signatoryName.trim(),
      designation: form.designation.trim(),
    };
    if (editingId) {
      updateMutation.mutate({ id: editingId, payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  const handleExport = (formatType: "excel" | "pdf") => {
    if (filteredEmployers.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no employers to export.",
        variant: "destructive",
      });
      return;
    }

    try {
      if (formatType === "excel") {
        const data = filteredEmployers.map((emp) => ({
          "Employer Name": emp.employerName || "—",
          "UEN / Tax Reference No.": emp.uen || "—",
          Address: emp.address || "—",
          "Signatory Name": emp.signatoryName || "—",
          Designation: emp.designation || "—",
          "Declaration Date": formatDisplayDate(emp.declarationDate),
        }));
        const worksheet = XLSX.utils.json_to_sheet(data);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Employers");
        XLSX.writeFile(workbook, `employers-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
        toast({ title: "Export successful", description: "Downloaded as Excel." });
      } else {
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        doc.setFontSize(16);
        doc.setTextColor(30, 58, 138);
        doc.text("Employer Declarations (IR8A)", 14, 15);
        (doc as any).autoTable({
          startY: 22,
          head: [["Employer Name", "UEN / Tax Ref No.", "Address", "Signatory Name", "Designation", "Declaration Date"]],
          body: filteredEmployers.map((emp) => [
            emp.employerName || "—",
            emp.uen || "—",
            emp.address || "—",
            emp.signatoryName || "—",
            emp.designation || "—",
            formatDisplayDate(emp.declarationDate),
          ]),
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: "bold" },
          styles: { fontSize: 8, cellPadding: 2 },
        });
        doc.save(`employers-${format(new Date(), "yyyy-MM-dd")}.pdf`);
        toast({ title: "Export successful", description: "Downloaded as PDF." });
      }
    } catch {
      toast({ title: "Export failed", description: "Could not export employers.", variant: "destructive" });
    }
  };

  const inputClass =
    "h-11 w-full rounded-[12px] border border-[#DCE4F2] bg-[#F4F7FC] px-3.5 text-sm font-medium text-[#0F1C33] placeholder:text-[#8598B2] focus:border-[#2563EB] focus:outline-none transition-colors";

  return (
    <>
      {showForm ? (
        <div className="space-y-6 pb-8">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={closeForm}
                className="mt-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[#1E3A8A] transition-opacity hover:opacity-75"
                aria-label="Back to Employers"
              >
                <ArrowLeft className="h-6 w-6" />
              </button>
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-[#1E3A8A]">
                  {editingId ? "Edit Employer" : "Create Employer"}
                </h1>
                <p className="mt-1 text-sm text-[#6B7280]">
                  Provide your company details as registered with IRAS.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E4EBF7] bg-white p-6 shadow-[0_4px_16px_rgba(30,58,138,0.06)] space-y-6">
            <div className="border-b border-[#EEF2F8] pb-4">
              <h2 className="text-lg font-bold text-[#1E3A5F]">Employer Details</h2>
              <p className="text-xs text-[#64748B]">Official company information for Singapore tax filing.</p>
            </div>
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel>Employer Name</FieldLabel>
                  <input
                    className={inputClass}
                    placeholder="Enter employer name"
                    value={form.employerName}
                    onChange={(event) => update("employerName", event.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>UEN / Tax Reference No.</FieldLabel>
                  <input
                    className={inputClass}
                    placeholder="e.g. 201234567A"
                    value={form.uen}
                    onChange={(event) => update("uen", event.target.value)}
                  />
                </div>
              </div>
              <div>
                <FieldLabel>Address</FieldLabel>
                <textarea
                  className="min-h-24 w-full resize-y rounded-[12px] border border-[#DCE4F2] bg-[#F4F7FC] p-3.5 text-sm font-medium text-[#0F1C33] placeholder:text-[#8598B2] focus:border-[#2563EB] focus:outline-none transition-colors"
                  placeholder="Enter registered business address"
                  value={form.address}
                  onChange={(event) => update("address", event.target.value)}
                />
              </div>
            </div>

            <div className="border-b border-[#EEF2F8] pb-4 pt-2">
              <h2 className="text-lg font-bold text-[#1E3A5F]">Employer's Declaration</h2>
              <p className="text-xs text-[#64748B]">
                This section is to be signed and confirmed by the employer or authorized signatory.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel>Signatory Name</FieldLabel>
                  <input
                    className={inputClass}
                    placeholder="Enter full name of signatory"
                    value={form.signatoryName}
                    onChange={(event) => update("signatoryName", event.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel>Designation</FieldLabel>
                  <input
                    className={inputClass}
                    placeholder="e.g. Director, HR Manager"
                    value={form.designation}
                    onChange={(event) => update("designation", event.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel>Declaration Date</FieldLabel>
                  <StringDatePicker
                    value={form.declarationDate}
                    onChange={(val) => update("declarationDate", val || "")}
                    className="h-11 w-full rounded-[12px] border border-[#DCE4F2] bg-[#F4F7FC] px-3.5 text-sm font-medium text-[#0F1C33] shadow-none hover:bg-[#F4F7FC] focus:border-[#2563EB]"
                    placeholder="Select declaration date"
                  />
                </div>
                <div>
                  <FieldLabel>Signature</FieldLabel>
                  <SignatureUpload value={form.signature} onChange={(value) => update("signature", value)} />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 border-t border-[#EEF2F8] pt-6">
              <ModalCancelButton onClick={closeForm} />
              <ModalSaveButton
                type="button"
                onClick={save}
                loading={createMutation.isPending || updateMutation.isPending}
                label={editingId ? "Update Employer" : "Save Employer"}
                loadingLabel={editingId ? "Updating..." : "Saving..."}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
          <ManagementPageHeader
            title="Employer's (IR8A)"
            titleClassName="text-[#1E3A8A]"
            action={
              <div className="flex flex-wrap gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className={managementExportButtonClass}
                      disabled={filteredEmployers.length === 0}
                    >
                      <Download className="h-4 w-4" />
                      Export
                      <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => handleExport("excel")}>
                      Excel
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleExport("pdf")}>
                      PDF
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  className={managementCreateButtonClass}
                  style={managementCreateButtonStyle}
                  onClick={openForm}
                >
                  <Plus className="mr-2 h-4 w-4" /> Create Employer
                </Button>
              </div>
            }
          />

          <ManagementSearchBar
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search..."
            className="mb-4 w-[440px] max-w-full"
            inputClassName="h-[48px] rounded-[12px] border border-[#E4EBF7]"
          />

          <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
            {isLoading ? (
              <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
            ) : visibleEmployers.length > 0 && filteredEmployers.length > 0 ? (
              <ManagementTableContainer>
                <Table>
                  <TableHeader>
                    <TableRow className="border-[#EEF2F8] hover:bg-transparent">
                      <TableHead className="bg-transparent font-['Plus_Jakarta_Sans',sans-serif] text-[16px] font-bold leading-none text-[#5B6B94]">
                        Employer Name
                      </TableHead>
                      <TableHead className="bg-transparent font-['Plus_Jakarta_Sans',sans-serif] text-[16px] font-bold leading-none text-[#5B6B94]">
                        UEN / Tax Reference No.
                      </TableHead>
                      <TableHead className="bg-transparent font-['Plus_Jakarta_Sans',sans-serif] text-[16px] font-bold leading-none text-[#5B6B94]">
                        Address
                      </TableHead>
                      <TableHead className="bg-transparent font-['Plus_Jakarta_Sans',sans-serif] text-[16px] font-bold leading-none text-[#5B6B94]">
                        Signatory Name
                      </TableHead>
                      <TableHead className="bg-transparent font-['Plus_Jakarta_Sans',sans-serif] text-[16px] font-bold leading-none text-[#5B6B94]">
                        Designation
                      </TableHead>
                      <TableHead className="bg-transparent font-['Plus_Jakarta_Sans',sans-serif] text-[16px] font-bold leading-none text-[#5B6B94]">
                        Declaration Date
                      </TableHead>
                      <TableHead className="w-px bg-transparent text-left font-['Plus_Jakarta_Sans',sans-serif] text-[16px] font-bold leading-none text-[#5B6B94]">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedItems.map((employer) => (
                      <TableRow key={employer.id} className="border-[#F1F5F9]">
                        <TableCell className="font-semibold text-[#0F1C33]">
                          {employer.employerName}
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex rounded-full bg-[#E2E8FB] px-2.5 py-1 text-[13px] font-bold text-[#1E3A8A]">
                            {employer.uen}
                          </span>
                        </TableCell>
                        <TableCell className="max-w-[240px] truncate text-[#64748B]">
                          {employer.address}
                        </TableCell>
                        <TableCell className="text-[#64748B]">
                          {employer.signatoryName}
                        </TableCell>
                        <TableCell className="text-[#64748B]">
                          {employer.designation}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-[#64748B]">
                          {formatDisplayDate(employer.declarationDate)}
                        </TableCell>
                        <TableCell className="w-px whitespace-nowrap">
                          <div className="flex items-center justify-start gap-2">
                            <button
                              type="button"
                              title="View employer"
                              onClick={() => setViewEmployer(employer)}
                              className="flex h-[32px] w-[32px] items-center justify-center rounded-lg bg-[#E2E8FB] text-[#5B6B94] transition-colors hover:bg-[#D6DFF8] active:scale-95"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Edit employer"
                              onClick={() => openEdit(employer)}
                              className="flex h-[32px] w-[32px] items-center justify-center rounded-lg bg-[#E2E8FB] text-[#2B6FE6] transition-colors hover:bg-[#D6DFF8] active:scale-95"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Delete employer"
                              onClick={() => deleteMutation.mutate(employer.id)}
                              className="flex h-[32px] w-[32px] items-center justify-center rounded-lg bg-[#FEE2E2] text-[#DC2626] transition-colors hover:bg-[#FECACA] active:scale-95"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ManagementTableContainer>
            ) : (
              <ManagementEmptyState
                title={searchTerm ? "No results found" : "No employers found"}
                description={
                  searchTerm
                    ? "Try adjusting your search terms."
                    : "Get started by creating a new employer declaration record."
                }
                action={
                  !searchTerm ? (
                    <Button
                      className="bg-[#1E3A8A] text-white shadow-sm hover:bg-[#1E3A8A]/90"
                      onClick={openForm}
                    >
                      <Plus className="mr-2 h-4 w-4" /> Add Employer
                    </Button>
                  ) : undefined
                }
              />
            )}
          </ManagementTableCard>
        </>
      )}

      {/* View Employer Dialog */}
      <EntityViewDialog
        open={viewEmployer != null}
        onOpenChange={(open) => !open && setViewEmployer(null)}
        title="Employer Details"
        onClose={() => setViewEmployer(null)}
        maxWidth="max-w-2xl"
      >
        {viewEmployer && (
          <div className="space-y-6">
            <EntityViewFieldGrid columns={2}>
              <EntityViewField label="Employer Name" value={viewEmployer.employerName || "—"} />
              <EntityViewField
                label="UEN / Tax Reference No."
                value={
                  <span className="inline-flex rounded-full bg-[#E2E8FB] px-2.5 py-1 text-[13px] font-bold text-[#1E3A8A]">
                    {viewEmployer.uen || "—"}
                  </span>
                }
              />
            </EntityViewFieldGrid>

            <EntityViewField label="Address" value={viewEmployer.address || "—"} />

            <div className="rounded-xl border border-[#EEF2F8] bg-[#F8FAFC] p-4 space-y-4">
              <h3 className="text-sm font-bold text-[#1E3A5F]">Employer's Declaration</h3>
              <EntityViewFieldGrid columns={2}>
                <EntityViewField label="Signatory Name" value={viewEmployer.signatoryName || "—"} />
                <EntityViewField label="Designation" value={viewEmployer.designation || "—"} />
                <EntityViewField label="Declaration Date" value={formatDisplayDate(viewEmployer.declarationDate)} />
              </EntityViewFieldGrid>

              {viewEmployer.signature && (
                <div>
                  <p className="mb-2 text-xs font-semibold text-[#5B6B94]">Signature</p>
                  <div className="flex h-24 max-w-xs items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
                    <img
                      src={viewEmployer.signature}
                      alt="Employer Signature"
                      className="max-h-20 max-w-full object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </EntityViewDialog>
    </>
  );
}
