import { useMemo, useState } from "react";
import { FileClock, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { RadiologyReport } from "@/features/radiology/types";

interface Props {
  reports: RadiologyReport[];
  activeId?: string;
  onOpen: (id: string) => void;
}

export function RadiologyHistory({ reports, activeId, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return reports;
    return reports.filter((report) => [report.patient_name, report.examination_type, report.body_part, report.status].some((value) => value?.toLowerCase().includes(needle)));
  }, [query, reports]);

  return (
    <Card className="glass-card">
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2"><FileClock className="h-4 w-4 text-primary" />Report history</CardTitle>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search patient or examination" className="pl-9" />
        </div>
      </CardHeader>
      <CardContent className="space-y-2 max-h-96 overflow-y-auto">
        {filtered.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">No matching radiology reports.</p>}
        {filtered.map((report) => (
          <button key={report.id} type="button" onClick={() => onOpen(report.id)} className={`w-full rounded-lg border p-3 text-left transition-colors ${activeId === report.id ? "border-primary bg-primary/10" : "border-border/60 hover:bg-muted/40"}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-sm truncate">{report.patient_name || "Patient"}</p>
                <p className="text-xs text-muted-foreground truncate">{report.examination_type}</p>
              </div>
              <Badge variant={report.status === "approved" ? "default" : "outline"} className="capitalize shrink-0">{report.status}</Badge>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">{new Date(report.created_at).toLocaleString()}</p>
          </button>
        ))}
      </CardContent>
    </Card>
  );
}
