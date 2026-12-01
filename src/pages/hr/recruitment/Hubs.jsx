// Recruitment pages that do the same job sit together as tabs of one page (?view=…), so the menu follows the hiring
// flow without duplicates: Overview + Reports, Requisitions + Openings, and Candidates + CV search.
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { PageLoading } from "../../../components/PageLoading";
import { Tabs } from "../../../components/employee/EmployeeShell";

const Overview = lazy(() => import("./Overview"));
const RecruitmentReports = lazy(() => import("./RecruitmentReports"));
const Candidates = lazy(() => import("./Candidates"));
const TalentSearch = lazy(() => import("./TalentSearch"));
const Openings = lazy(() => import("./Openings"));
const Requisitions = lazy(() => import("./Requisitions"));

function Hub({ tabs }) {
  const [params, setParams] = useSearchParams();
  const view = tabs.some((t) => t.id === params.get("view")) ? params.get("view") : tabs[0].id;
  const Page = tabs.find((t) => t.id === view).Page;
  return (
    <div className="space-y-5">
      <Tabs tabs={tabs} value={view} onChange={(id) => setParams(id === tabs[0].id ? {} : { view: id })} />
      <Suspense fallback={<PageLoading />}><Page /></Suspense>
    </div>
  );
}

const HOME_TABS = [{ id: "overview", label: "Overview", Page: Overview }, { id: "reports", label: "Reports", Page: RecruitmentReports }];
const POSITION_TABS = [{ id: "openings", label: "Openings", Page: Openings }, { id: "requisitions", label: "Requisitions", Page: Requisitions }];
const CANDIDATE_TABS = [{ id: "all", label: "All Candidates", Page: Candidates }, { id: "search", label: "Search CVs", Page: TalentSearch }];

/** Recruitment home: the overview, and the reports. */
export function RecruitmentHome() {
  return <Hub tabs={HOME_TABS} />;
}

/** The positions being hired for (openings) and the hiring requests behind them (requisitions). */
export function PositionsHub() {
  return <Hub tabs={POSITION_TABS} />;
}

/** Everyone in the pipeline, and searching the CV repository / matching CVs to a JD. */
export function CandidatesHub() {
  return <Hub tabs={CANDIDATE_TABS} />;
}
