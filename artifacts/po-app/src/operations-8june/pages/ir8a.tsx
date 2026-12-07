import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { recordVisibleInWorkingYear } from "@/lib/date-range";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePagination } from "@/hooks/use-pagination";
import { ListPagination } from "@/components/list-pagination";
import { mapEmployeeResidency } from "@/operations-8june/types/singapore-payroll";
import {
  buildIr8aLine,
  ir8aStatusClass,
  money,
  type Ir8aEmployeeRow,
  type Ir8aLine,
  type Ir8aPayrollConfigRow,
  type Ir8aPayrollRecord,
} from "@/operations-8june/lib/ir8a-data";
import {
  Users,
  DollarSign,
  Shield,
  FileText,
  Search,
  Download,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/auth-context";
import { downloadIr8aForm, Ir8aFormView, type Ir8aOfficialFormData } from "@/operations-8june/pages/ir8a-form-view";
import { Ir8aGenerateDialog } from "@/operations-8june/pages/ir8a-generate-dialog";

function attentionIssue(line: Ir8aLine) {
  const employee = line.employee;
  if (!String(employee.nricNumber || "").trim()) return "Missing NRIC / FIN";
  if (!String(employee.designation || "").trim()) return "Missing Designation";
  if (!String(employee.joinDate || "").trim()) return "Missing Date of Commencement";
  const { residencyType } = mapEmployeeResidency({
    nationality: employee.nationality,
    prStatus: employee.prStatus,
  });
  if (line.employeeCpf <= 0 && line.employerCpf <= 0 && residencyType !== "foreigner") return "Missing CPF Data";
  return null;
}

type EmployeeRow = Ir8aEmployeeRow;
type PayrollRecord = Ir8aPayrollRecord;
type PayrollConfigRow = Ir8aPayrollConfigRow;

function formDataFor(
  line: Ir8aLine,
  year: number,
  company: {
    name?: string | null;
    registrationNo?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null,
  employer?: {
    employerName?: string | null;
    uen?: string | null;
    address?: string | null;
    signatoryName?: string | null;
    designation?: string | null;
    declarationDate?: string | null;
    signature?: string | null;
  } | null,
): Ir8aOfficialFormData {
  const emp = line.employee;
  const bank =
    [emp.bankName, emp.bankAccount].map((v) => String(v || "").trim()).filter(Boolean).join(" — ") || "";
  const employerContact = [company?.phone?.trim(), company?.email?.trim()].filter(Boolean).join(" / ");
  return {
    year,
    employerName: employer?.employerName?.trim() || company?.name?.trim() || "",
    employerUen: employer?.uen?.trim() || company?.registrationNo?.trim() || "",
    employerAddress: employer?.address?.trim() || company?.address?.trim() || "",
    employerContact,
    employeeName: emp.name?.trim() || "",
    nric: emp.nricNumber?.trim() || emp.passportNumber?.trim() || "",
    dateOfBirth: emp.dateOfBirth || null,
    gender: emp.gender?.trim() || "",
    residentialAddress: emp.address?.trim() || "",
    designation: emp.designation?.trim() || "",
    commencement: emp.joinDate || null,
    cessation: null,
    bank,
    grossSalary: line.grossSalary,
    bonus: line.bonus,
    directorsFees: line.directorsFees,
    fees: line.fees,
    allowances: line.allowances,
    otherPayments: line.otherPayments,
    gross: line.gross,
    employeeCpf: line.employeeCpf,
    employerCpf: line.employerCpf,
    benefitsInKind: line.benefitsInKind,
    shareOption: line.shareOption,
    retirementBenefits: line.retirementBenefits,
    incomeTaxBorne: line.incomeTaxBorneByEmployee,
    incomeTaxBorneByEmployer: false,
    signatoryName: employer?.signatoryName?.trim() || "",
    signatoryDesignation: employer?.designation?.trim() || "",
    declarationDate: employer?.declarationDate || "",
    signature: employer?.signature || "",
  };
}

export default function Ir8aPage() {
  const { selectedCompany } = useAuth();
  const [, setLocation] = useLocation();
  const workingYear = useWorkingYearBounds();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  useEffect(() => {
    if (workingYear.active) setYear(String(workingYear.year));
  }, [workingYear.active, workingYear.year]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedCard, setSelectedCard] = useState<"employees" | "gross" | "cpf" | "status">("employees");
  const [hoveredCard, setHoveredCard] = useState<"employees" | "gross" | "cpf" | "status" | null>(null);

  const isCardHighlighted = (key: "employees" | "gross" | "cpf" | "status") =>
    hoveredCard ? hoveredCard === key : selectedCard === key;

  const cardHighlightStyle = {
    background: "linear-gradient(135deg, #2F4FC4 0%, #2B7BE8 100%)",
  };
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [submittedIds, setSubmittedIds] = useState<number[]>([]);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generatePhase, setGeneratePhase] = useState<"running" | "done">("running");
  const [generateRun, setGenerateRun] = useState(0);
  const [processed, setProcessed] = useState(0);
  const [progressPercent, setProgressPercent] = useState(0);
  const [checkedAttention, setCheckedAttention] = useState<number[]>([]);
  const [formOpen, setFormOpen] = useState(false);

  const { data: employees = [], isLoading: employeesLoading } = useQuery<EmployeeRow[]>({
    queryKey: ["/api/employees"],
  });
  const { data: payrollRecords = [], isLoading: recordsLoading } = useQuery<PayrollRecord[]>({
    queryKey: ["/api/payroll/records"],
  });
  const { data: payrollConfigs = [] } = useQuery<PayrollConfigRow[]>({
    queryKey: ["/api/payroll/configs"],
  });
  const { data: ir8aEmployers = [] } = useQuery<{
    employerName?: string | null;
    uen?: string | null;
    address?: string | null;
    signatoryName?: string | null;
    designation?: string | null;
    declarationDate?: string | null;
    signature?: string | null;
  }[]>({
    queryKey: ["/api/ir8a/employers"],
  });

  const assessmentYear = Number(year);
  const visibleEmployees = useMemo(
    () => employees.filter((employee) => recordVisibleInWorkingYear(employee.joinDate || employee.createdAt, workingYear)),
    [employees, workingYear],
  );
  const lines = useMemo(
    () => visibleEmployees.map((employee) => {
      const config = payrollConfigs.find(
        (item) => Number(item.employeeId) === Number(employee.id) && item.isActive !== false,
      ) || payrollConfigs.find((item) => Number(item.employeeId) === Number(employee.id));
      return buildIr8aLine(employee, payrollRecords, config, assessmentYear, submittedIds.includes(employee.id));
    }),
    [visibleEmployees, payrollRecords, payrollConfigs, assessmentYear, submittedIds],
  );
  const linesRef = useRef(lines);
  linesRef.current = lines;

  useEffect(() => {
    if (!generateOpen || generatePhase !== "running") return;
    const duration = 2800;
    const started = Date.now();
    setProcessed(0);
    setProgressPercent(0);
    const timer = window.setInterval(() => {
      const count = linesRef.current.length;
      const ratio = Math.min(1, (Date.now() - started) / duration);
      setProgressPercent(Math.round(ratio * 100));
      setProcessed(count === 0 ? 0 : Math.min(count, Math.round(ratio * count)));
      if (ratio >= 1) {
        window.clearInterval(timer);
        setProcessed(count);
        setProgressPercent(100);
        setGeneratePhase("done");
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [generateOpen, generatePhase, generateRun]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lines.filter((line) => {
      if (statusFilter !== "all" && line.status !== statusFilter) return false;
      if (!q) return true;
      const employee = line.employee;
      return [employee.name, employee.employeeId, employee.nricNumber]
        .some((value) => String(value || "").toLowerCase().includes(q));
    });
  }, [lines, search, statusFilter]);

  const { page, setPage, totalPages, paginatedItems, totalItems } = usePagination(filtered, 10);
  const selected = lines.find((line) => line.employee.id === selectedId) || null;
  const readyCount = lines.filter((line) => line.status === "Ready" || line.status === "Submitted").length;
  const pendingCount = lines.length - readyCount;
  const activeCount = employees.filter((employee) => String(employee.status || "active") === "active").length;
  const totalGross = lines.reduce((sum, line) => sum + line.gross, 0);
  const totalCpf = lines.reduce((sum, line) => sum + line.employeeCpf + line.employerCpf, 0);
  const from = totalItems === 0 ? 0 : (page - 1) * 10 + 1;
  const to = Math.min(page * 10, totalItems);

  const attention = lines.flatMap((line) => {
    const issue = attentionIssue(line);
    if (!issue) return [];
    return [{
      id: line.employee.id,
      name: line.employee.name || "—",
      nric: line.employee.nricNumber || "—",
      issue,
    }];
  });
  const formData = selected ? formDataFor(selected, assessmentYear, selectedCompany, ir8aEmployers[0]) : null;

  function openEmployee(id: number) {
    setSelectedId(id);
  }

  function startGenerate() {
    setProcessed(0);
    setProgressPercent(0);
    setGeneratePhase("running");
    setGenerateRun((run) => run + 1);
    setGenerateOpen(true);
  }

  function openForm(print: boolean) {
    if (!selected) return;
    setFormOpen(true);
    if (!print) return;
    if (formData) downloadIr8aForm(formData);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1E40AF]">IR8A – Employment Income Declaration</h1>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="text-sm font-normal text-slate-500">Year of Assessment</span>
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="h-10 w-[110px] rounded-xl border border-slate-200 bg-white font-medium text-slate-800 shadow-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[2024, 2025, 2026, 2027, 2028].map((value) => (
                <SelectItem key={value} value={String(value)}>{value}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Total Employees */}
        {(() => {
          const highlighted = isCardHighlighted("employees");
          return (
            <button
              type="button"
              onClick={() => setSelectedCard("employees")}
              onMouseEnter={() => setHoveredCard("employees")}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard("employees")}
              onBlur={() => setHoveredCard(null)}
              className={cn(
                "relative flex min-h-[128px] w-full flex-col justify-between rounded-2xl p-5 text-left transition-all duration-200 outline-none cursor-pointer",
                highlighted
                  ? "border border-transparent text-white shadow-[0_4px_16px_rgba(47,79,196,0.18)]"
                  : "border border-slate-100 bg-white text-[#0F172A] shadow-sm hover:shadow-[0_4px_16px_rgba(47,79,196,0.08)]"
              )}
              style={highlighted ? cardHighlightStyle : undefined}
            >
              <div className="flex items-start justify-between">
                <span className={cn("text-xs font-medium", highlighted ? "text-white/90" : "text-[#64748B]")}>
                  Total Employees
                </span>
                <div className={cn("flex h-9 w-9 items-center justify-center rounded-full transition-colors", highlighted ? "bg-white/20 text-white" : "bg-[#EFF6FF] text-[#2563EB]")}>
                  <Users className="h-4.5 w-4.5" />
                </div>
              </div>
              <div className="mt-3">
                <p className={cn("text-3xl font-bold tracking-tight", highlighted ? "text-white" : "text-[#0F172A]")}>
                  {lines.length || employees.length}
                </p>
                <p className={cn("mt-1 text-xs", highlighted ? "text-white/80" : "text-slate-400")}>
                  {activeCount} Active employees
                </p>
              </div>
            </button>
          );
        })()}

        {/* Card 2: Total Gross Employment Income */}
        {(() => {
          const highlighted = isCardHighlighted("gross");
          return (
            <button
              type="button"
              onClick={() => setSelectedCard("gross")}
              onMouseEnter={() => setHoveredCard("gross")}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard("gross")}
              onBlur={() => setHoveredCard(null)}
              className={cn(
                "relative flex min-h-[128px] w-full flex-col justify-between rounded-2xl p-5 text-left transition-all duration-200 outline-none cursor-pointer",
                highlighted
                  ? "border border-transparent text-white shadow-[0_4px_16px_rgba(47,79,196,0.18)]"
                  : "border border-slate-100 bg-white text-[#0F172A] shadow-sm hover:shadow-[0_4px_16px_rgba(47,79,196,0.08)]"
              )}
              style={highlighted ? cardHighlightStyle : undefined}
            >
              <div className="flex items-start justify-between">
                <span className={cn("text-xs font-medium", highlighted ? "text-white/90" : "text-[#64748B]")}>
                  Total Gross Employment Income
                </span>
                <div className={cn("flex h-9 w-9 items-center justify-center rounded-full transition-colors", highlighted ? "bg-white/20 text-white" : "bg-[#ECFDF5] text-[#10B981]")}>
                  <DollarSign className="h-4.5 w-4.5" />
                </div>
              </div>
              <div className="mt-3">
                <p className={cn("text-2xl font-bold tracking-tight", highlighted ? "text-white" : "text-[#0F172A]")}>
                  SGD {money(totalGross)}
                </p>
                <p className={cn("mt-1 text-xs", highlighted ? "text-white/80" : "text-slate-400")}>
                  (Annual)
                </p>
              </div>
            </button>
          );
        })()}

        {/* Card 3: Total CPF Contribution */}
        {(() => {
          const highlighted = isCardHighlighted("cpf");
          return (
            <button
              type="button"
              onClick={() => setSelectedCard("cpf")}
              onMouseEnter={() => setHoveredCard("cpf")}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard("cpf")}
              onBlur={() => setHoveredCard(null)}
              className={cn(
                "relative flex min-h-[128px] w-full flex-col justify-between rounded-2xl p-5 text-left transition-all duration-200 outline-none cursor-pointer",
                highlighted
                  ? "border border-transparent text-white shadow-[0_4px_16px_rgba(47,79,196,0.18)]"
                  : "border border-slate-100 bg-white text-[#0F172A] shadow-sm hover:shadow-[0_4px_16px_rgba(47,79,196,0.08)]"
              )}
              style={highlighted ? cardHighlightStyle : undefined}
            >
              <div className="flex items-start justify-between">
                <span className={cn("text-xs font-medium", highlighted ? "text-white/90" : "text-[#64748B]")}>
                  Total CPF Contribution
                </span>
                <div className={cn("flex h-9 w-9 items-center justify-center rounded-full transition-colors", highlighted ? "bg-white/20 text-white" : "bg-[#EFF6FF] text-[#3B82F6]")}>
                  <Shield className="h-4.5 w-4.5" />
                </div>
              </div>
              <div className="mt-3">
                <p className={cn("text-2xl font-bold tracking-tight", highlighted ? "text-white" : "text-[#0F172A]")}>
                  SGD {money(totalCpf)}
                </p>
                <p className={cn("mt-1 text-xs", highlighted ? "text-white/80" : "text-slate-400")}>
                  (Annual)
                </p>
              </div>
            </button>
          );
        })()}

        {/* Card 4: IR8A Status */}
        {(() => {
          const highlighted = isCardHighlighted("status");
          return (
            <button
              type="button"
              onClick={() => setSelectedCard("status")}
              onMouseEnter={() => setHoveredCard("status")}
              onMouseLeave={() => setHoveredCard(null)}
              onFocus={() => setHoveredCard("status")}
              onBlur={() => setHoveredCard(null)}
              className={cn(
                "relative flex min-h-[128px] w-full flex-col justify-between rounded-2xl p-5 text-left transition-all duration-200 outline-none cursor-pointer",
                highlighted
                  ? "border border-transparent text-white shadow-[0_4px_16px_rgba(47,79,196,0.18)]"
                  : "border border-slate-100 bg-white text-[#0F172A] shadow-sm hover:shadow-[0_4px_16px_rgba(47,79,196,0.08)]"
              )}
              style={highlighted ? cardHighlightStyle : undefined}
            >
              <div className="flex items-start justify-between">
                <span className={cn("text-xs font-medium", highlighted ? "text-white/90" : "text-[#64748B]")}>
                  IR8A Status
                </span>
                <div className={cn("flex h-9 w-9 items-center justify-center rounded-full transition-colors", highlighted ? "bg-white/20 text-white" : "bg-[#FFFBEB] text-[#F59E0B]")}>
                  <FileText className="h-4.5 w-4.5" />
                </div>
              </div>
              <div className="mt-3">
                <p className={cn("text-xl font-bold tracking-tight", highlighted ? "text-white" : "text-[#0F172A]")}>
                  {readyCount} Ready / {pendingCount} Pending
                </p>
                <div className={cn("mt-3.5 h-1.5 w-full overflow-hidden rounded-full transition-colors", highlighted ? "bg-white/25" : "bg-[#FEF3C7]")}>
                  <div
                    className={cn("h-full rounded-full transition-all", highlighted ? "bg-white" : "bg-[#F59E0B]")}
                    style={{ width: `${lines.length > 0 ? (readyCount / lines.length) * 100 : 0}%` }}
                  />
                </div>
              </div>
            </button>
          );
        })()}
      </div>

      {/* Action & Filter Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-bold text-[#0F172A]">Employee IR8A Records</h2>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by name, NRIC or employee code"
              className="h-10 rounded-xl border border-slate-200 bg-white pl-9 text-sm shadow-sm placeholder:text-slate-400"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-10 w-36 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 shadow-sm">
              <SelectValue placeholder="All Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="Ready">Ready</SelectItem>
              <SelectItem value="Check">Check</SelectItem>
              <SelectItem value="Pending">Pending</SelectItem>
              <SelectItem value="Submitted">Submitted</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Table Card */}
      <div className="rounded-[24px] border border-slate-100 bg-white p-6 shadow-sm space-y-4">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
                <th className="w-12 pb-3.5 pl-2" />
                <th className="pb-3.5 px-4 font-medium text-slate-500">Employee</th>
                <th className="pb-3.5 px-4 font-medium text-slate-500">NRIC / FIN</th>
                <th className="pb-3.5 px-4 text-right font-medium text-slate-500">Gross Income (SGD)</th>
                <th className="pb-3.5 px-4 text-right font-medium text-slate-500">CPF (SGD)</th>
                <th className="pb-3.5 pr-2 pl-4 text-right font-medium text-slate-500">Status</th>
              </tr>
            </thead>
            <tbody>
              {employeesLoading || recordsLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">Loading employees...</td>
                </tr>
              ) : paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">No employees found.</td>
                </tr>
              ) : (
                paginatedItems.map((line) => {
                  const employee = line.employee;
                  const selectedRow = selectedId === employee.id;
                  return (
                    <tr
                      key={employee.id}
                      className={cn(
                        "cursor-pointer border-b border-slate-50/80 transition-colors hover:bg-slate-50/60",
                        selectedRow && "bg-blue-50/50"
                      )}
                      onClick={() => openEmployee(employee.id)}
                    >
                      <td className="py-3.5 pl-2 pr-2" onClick={(event) => event.stopPropagation()}>
                        <Checkbox
                          checked={selectedRow}
                          onCheckedChange={() => openEmployee(employee.id)}
                          aria-label={`Open IR8A for ${employee.name || "employee"}`}
                          className="h-4.5 w-4.5 rounded-md border-slate-300 data-[state=checked]:bg-[#2563EB] data-[state=checked]:border-[#2563EB]"
                        />
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#0F172A] text-sm">{employee.name || "—"}</div>
                        <div className="text-xs text-slate-400 font-normal mt-0.5">{employee.employeeId || "—"}</div>
                      </td>
                      <td className="py-3.5 px-4 text-sm text-slate-400 font-normal">{employee.nricNumber || "—"}</td>
                      <td className="py-3.5 px-4 text-right font-bold text-[#0F172A] text-sm tabular-nums">{money(line.gross)}</td>
                      <td className="py-3.5 px-4 text-right font-bold text-[#0F172A] text-sm tabular-nums">{money(line.employeeCpf + line.employerCpf)}</td>
                      <td className="py-3.5 pr-2 pl-4 text-right">
                        <span className={cn("inline-flex items-center justify-center rounded-full px-4 py-1 text-xs font-semibold", ir8aStatusClass(line.status))}>
                          {line.status}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-400">Showing {from} – {to} of {totalItems} employees</p>
          {totalPages > 1 && <ListPagination page={page} totalPages={totalPages} onPageChange={setPage} />}
        </div>
      </div>

      <Dialog open={selected != null && !generateOpen && !formOpen} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-h-[92vh] w-[min(1080px,calc(100vw-2rem))] max-w-none overflow-y-auto">
          {selected && (
            <>
              <DialogHeader className="space-y-3 pr-8">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <DialogTitle className="text-lg">IR8A – Employee Details</DialogTitle>
                    <p className="mt-1 text-sm text-[#6B7280]">
                      {selected.employee.name} <span className="mx-1">|</span> {selected.employee.employeeId || "—"} <span className="mx-1">|</span> {selected.employee.nricNumber || "—"} <span className="mx-1">|</span> {selected.employee.designation || "—"}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-[#2563EB]">YA {year}</span>
                </div>
              </DialogHeader>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,0.8fr)]">
                  <div className="space-y-3">
                    <StatementTable
                      title="Employment Income (As per IR8A)"
                      leftHeader="Type of Income"
                      rows={[
                        { label: "1. Gross Salary, Wages and Other Employment Income", value: selected.grossSalary },
                        { label: "2. Bonus", value: selected.bonus },
                        { label: "3. Director's Fees", value: selected.directorsFees },
                        { label: "4. Fees (including Commissions)", value: selected.fees },
                        { label: "5. Allowances", value: selected.allowances },
                        { label: "6. Other Payments", value: selected.otherPayments },
                        { label: "Gross Employment Income", value: selected.gross, emphasize: true, accent: true },
                      ]}
                    />
                    <StatementTable
                      title="CPF Contributions"
                      leftHeader="Type"
                      rows={[
                        { label: "Employee CPF Contribution", value: selected.employeeCpf },
                        { label: "Employer CPF Contribution", value: selected.employerCpf },
                      ]}
                    />
                    <StatementTable
                      title="Other Income / Benefits"
                      leftHeader="Type of Income"
                      rows={[
                        { label: "1. Benefits-in-Kind", value: selected.benefitsInKind },
                        { label: "2. Share Option / Other Income", value: selected.shareOption },
                        { label: "3. Retirement Benefits", value: selected.retirementBenefits },
                        { label: "4. Income Tax Borne by Employee", value: selected.incomeTaxBorneByEmployee },
                        {
                          label: "Total – Other Income / Benefits",
                          value: selected.benefitsInKind + selected.shareOption + selected.retirementBenefits + selected.incomeTaxBorneByEmployee,
                          emphasize: true,
                          accent: true,
                        },
                      ]}
                    />
                  </div>
                  <div className="space-y-3">
                    <StatementTable
                      title="Employee Information"
                      leftHeader="Field"
                      rightHeader="Details"
                      rows={[
                        { label: "Name", value: selected.employee.name || "—" },
                        { label: "NRIC / FIN", value: selected.employee.nricNumber || "—" },
                        { label: "Employee ID", value: selected.employee.employeeId || "—" },
                        { label: "Designation", value: selected.employee.designation || "—" },
                      ]}
                    />
                    <div className="rounded-xl border border-[#DBEAFE] bg-[#F8FBFF] p-4">
                      <h3 className="text-sm font-semibold text-[#111827]">IR8A Preview</h3>
                      <p className="mt-2 text-sm text-[#6B7280]">
                        All fields are auto-populated from payroll and CPF calculations. You can review, edit (if required) and generate the IR8A form.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        className="mt-4 w-full gap-2"
                        onClick={() => openForm(false)}
                      >
                        <Download className="h-4 w-4" />
                        View IR8A
                      </Button>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Button
                        type="button"
                        className="w-full justify-center gap-2 bg-[#2563EB] hover:bg-[#1D4ED8]"
                        onClick={startGenerate}
                      >
                        <FileText className="h-4 w-4" /> Generate IR8A
                      </Button>
                    </div>
                    <Section title="Validation" source="" tone="amber">
                      <div className="space-y-2">
                        {selected.checks.map((check) => (
                          <div key={check.label} className="flex items-center gap-2 text-sm text-[#374151]">
                            <CheckCircle2 className={cn("h-4 w-4", check.ok ? "text-emerald-600" : "text-amber-500")} />
                            {check.label}
                          </div>
                        ))}
                      </div>
                    </Section>
                  </div>
                </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Ir8aGenerateDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        year={year}
        onYearChange={setYear}
        phase={generatePhase}
        processed={processed}
        total={lines.length}
        percent={progressPercent}
        successCount={Math.max(lines.length - attention.length, 0)}
        attention={attention}
        checkedIds={checkedAttention}
        onToggle={(id) => {
          setCheckedAttention((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
        }}
        onToggleAll={(checked) => {
          setCheckedAttention(checked ? attention.map((row) => row.id) : []);
        }}
        onView={() => openForm(false)}
        onDownload={() => openForm(true)}
        onUpdate={(id) => {
          setGenerateOpen(false);
          setFormOpen(false);
          setSelectedId(null);
          setLocation(`/employees/${id}/edit`);
        }}
      />
      <Ir8aFormView
        open={formOpen && formData != null}
        onOpenChange={setFormOpen}
        data={formData}
      />
    </div>
  );
}

function Section({
  title,
  source,
  tone,
  children,
}: {
  title: string;
  source: string;
  tone: "emerald" | "sky" | "violet" | "amber";
  children: ReactNode;
}) {
  const tones = {
    emerald: "border-emerald-100 bg-emerald-50/60",
    sky: "border-sky-100 bg-sky-50/60",
    violet: "border-violet-100 bg-violet-50/60",
    amber: "border-amber-100 bg-amber-50/70",
  };
  return (
    <div className={cn("rounded-xl border p-4", tones[tone])}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#111827]">{title}</h3>
        {source ? <span className="text-xs text-[#6B7280]">{source} · Auto</span> : null}
      </div>
      {children}
    </div>
  );
}

function StatementTable({
  title,
  leftHeader,
  rightHeader = "Amount (S$)",
  rows,
}: {
  title: string;
  leftHeader: string;
  rightHeader?: string;
  rows: { label: string; value: number | string; emphasize?: boolean; accent?: boolean }[];
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#D7E6F5] bg-white">
      <div className="bg-[#E7F1FC] px-4 py-2.5">
        <h3 className="text-sm font-semibold text-[#111827]">{title}</h3>
      </div>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-[#E5E7EB]">
            <th className="px-4 py-3 text-left font-bold text-[#2563EB]">{leftHeader}</th>
            <th className="px-4 py-3 text-right font-bold text-[#2563EB]">{rightHeader}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.label}
              className={cn(
                "border-b border-[#EEF2F6] last:border-b-0",
                row.emphasize && "bg-[#E7F1FC]",
              )}
            >
              <td className={cn("px-4 py-3", row.accent ? "font-bold text-[#2563EB]" : "text-[#111827]", row.emphasize && "font-bold")}>{row.label}</td>
              <td className={cn("px-4 py-3 text-right", row.accent ? "font-bold text-[#2563EB]" : "text-[#111827]", row.emphasize && "font-bold", typeof row.value === "number" && "tabular-nums")}>
                {typeof row.value === "number" ? money(row.value) : row.value}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
