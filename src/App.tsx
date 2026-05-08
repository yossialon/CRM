import { useState, useMemo, useEffect, useRef, useCallback } from "react";

const MODEL = "claude-sonnet-4-5-20250929";
const STORAGE_KEY = "alons_leads_v3";
const SUPPLIERS_KEY = "alons_suppliers_v3";
const AUTOLEADS_KEY = "alons_autoleads_v3";
const LAST_AUTO_KEY = "alons_last_auto_v3";
const AUTO_INTERVAL_MS = 5 * 60 * 60 * 1000;

const SEED_LEADS = [
  { id: 1, name: "David Cohen", phone: "954-555-0192", email: "d.cohen@email.com", type: "Homeowner", area: "Boca Raton", status: "qualified", source: "Referral", notes: "Wants full kitchen remodel, budget ~$25k", date: "2026-04-28" },
  { id: 2, name: "Miami Contractors LLC", phone: "305-555-0347", email: "info@miamicontractors.com", type: "Contractor", area: "Miami", status: "contacted", source: "Google Maps", notes: "Large residential projects, looking for cabinet supplier", date: "2026-04-30" },
  { id: 3, name: "Sarah Levy", phone: "561-555-0821", email: "sarah.levy@gmail.com", type: "Homeowner", area: "Delray Beach", status: "new", source: "Web Form", notes: "Recently moved, wants custom shaker cabinets", date: "2026-05-01" },
];

const SEED_SUPPLIERS = [
  { id: 1, name: "WoodCraft Materials", contact: "Tom Hernandez", phone: "954-400-1122", email: "tom@woodcraft.com", category: "Wood & MDF", status: "active", notes: "Primary supplier for MDF sheets. Net-30 terms.", lastContact: "2026-04-25" },
  { id: 2, name: "Premier Hardware Co.", contact: "Lisa Park", phone: "305-400-3344", email: "lisa@premhardware.com", category: "Hardware", status: "active", notes: "Handles all drawer slides and hinges. Volume discount >200 units.", lastContact: "2026-04-20" },
];

const AREAS = ["Boca Raton","Miami","Fort Lauderdale","Boynton Beach","Pompano Beach","Coral Springs","Hollywood","Aventura","Tampa","Delray Beach","West Palm Beach","Parkland","Weston","Naples","Plantation","Doral","Hialeah","Kendall","Sunrise","Pembroke Pines","Miramar","St. Petersburg","Clearwater","Brandon","Wesley Chapel"];
const LEAD_TYPES = ["Homeowner","Contractor","Developer"];
const SOURCES = ["Manual","Google Maps","Referral","Web Form","LinkedIn","Social Media","Nextdoor","Facebook Groups","Reddit","Instagram","Houzz","Auto-Scan"];
const SUPPLIER_CATS = ["Wood & MDF","Hardware","Laminates","Paint & Finish","Countertops","Appliances","Other"];
const AUTO_SEARCH_AREAS = ["Boca Raton","Fort Lauderdale","Miami","West Palm Beach","Tampa","Coral Springs","Weston","Delray Beach","Pembroke Pines"];

const mem = {};
const store = {
  get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return mem[k]||null; } },
  set: (k,v) => { try { localStorage.setItem(k,JSON.stringify(v)); } catch {} mem[k]=v; }
};

// ── PROMPT BUILDERS ──────────────────────────────────────────────────────────

function buildContractorPrompt(area) {
  return `You are a lead generation specialist for Alon's Kitchens, a custom cabinet manufacturer in South Florida. Use web search to find REAL, CURRENTLY ACTIVE kitchen remodeling contractors and general contractors in ${area}, Florida.

Search for:
1. Google Maps listings: search "kitchen remodeling contractor ${area} FL" and "general contractor ${area} Florida" — extract real business names, phone numbers, websites, and Google ratings
2. Houzz pro directory: search "Houzz kitchen remodeler ${area} Florida" — find real professionals with active profiles
3. Angi/HomeAdvisor listings: search "kitchen remodel ${area} FL site:angi.com OR site:homeadvisor.com"
4. Local Facebook business pages: search "kitchen remodeling ${area} FL Facebook"
5. BBB listings: search "kitchen cabinet contractor ${area} FL site:bbb.org"

For each result, extract the ACTUAL business name, phone number, email or website, and any details about their projects or services. Do NOT make up names or numbers — only include what you actually find.

Return ONLY a raw JSON array (no markdown, no explanation) of up to 8 real businesses found. Each object:
{
  "name": "Actual business name from search",
  "phone": "Real phone number or empty string",
  "email": "Real email or empty string",
  "website": "Real website URL or empty string",
  "area": "${area}",
  "type": "Contractor",
  "source": "Where exactly you found them (e.g. Google Maps, Houzz, Angi)",
  "rating": "Their rating if found, e.g. 4.8/5 or empty string",
  "potential": "high or medium or low based on project volume and reviews",
  "notes": "Specific detail about this business — what they do, how many reviews, project types, anything that makes them a good cabinet buyer"
}`;
}

function buildHomeownerPrompt(area) {
  return `You are a lead generation specialist for Alon's Kitchens, a custom cabinet company in South Florida. Use web search to find REAL homeowners in ${area}, Florida who are actively seeking kitchen renovations RIGHT NOW in 2025-2026.

Search these specific sources:
1. Nextdoor posts: search "Nextdoor ${area} kitchen remodel contractor recommendation 2025"
2. Reddit: search "site:reddit.com ${area} kitchen remodel 2025" and "reddit r/southflorida OR r/tampa kitchen cabinets 2025"
3. Houzz discussion boards: search "Houzz ${area} Florida kitchen remodel questions 2025"
4. Neighborhood Facebook groups: search "Facebook group ${area} FL kitchen renovation recommendation 2025"
5. Permit filings: search "${area} Florida building permit kitchen remodel 2025 filetype:pdf OR site:pbcgov.com OR site:broward.org OR site:miamidade.gov"
6. Craigslist: search "site:craigslist.org ${area} kitchen remodel"

Look for REAL posts with real details — names, neighborhoods, what they need. Even if you only find anonymous posts, describe them specifically (e.g. "Homeowner in Boca Raton posted on Nextdoor 3/2025 asking for kitchen cabinet quotes, 3BR/2BA home, budget mentioned ~$15k").

Return ONLY a raw JSON array (no markdown) of up to 8 leads found. Each object:
{
  "name": "Real name if found, or descriptive identifier like 'Nextdoor user - Boca Raton'",
  "phone": "Real phone if found or empty string",
  "email": "Real email if found or empty string",
  "website": "",
  "area": "${area}",
  "type": "Homeowner",
  "source": "Exact platform and URL or post detail",
  "rating": "",
  "potential": "high, medium, or low",
  "notes": "Specific details: what they posted, when, what they need, budget if mentioned, home size if mentioned"
}`;
}

function buildDeveloperPrompt(area) {
  return `You are a lead generation specialist for Alon's Kitchens, a custom kitchen cabinet company in South Florida. Use web search to find REAL real estate developers and builders with active residential projects in ${area}, Florida in 2025-2026 that will need kitchen cabinets.

Search for:
1. New construction permits: search "${area} Florida new residential construction permit 2025 site:pbcgov.com OR site:broward.org OR site:miamidade.gov OR site:hillsboroughcounty.org"
2. Active developments: search "new homes ${area} FL 2025 developer builder" and "new construction townhomes condos ${area} Florida 2025"
3. LinkedIn company pages: search "site:linkedin.com real estate developer ${area} Florida residential 2025"
4. Local news: search "${area} Florida new residential development groundbreaking 2025"
5. Developer directories: search "NAHB builder ${area} Florida" and "Florida HBA builder ${area}"
6. Zillow/Realtor new construction: search "site:zillow.com new construction ${area} FL 2025"

Return ONLY a raw JSON array (no markdown) of up to 8 real developers/builders. Each object:
{
  "name": "Actual company or developer name",
  "phone": "Real phone number or empty string",
  "email": "Real email or empty string",
  "website": "Real website URL or empty string",
  "area": "${area}",
  "type": "Developer",
  "source": "Where you found them",
  "rating": "",
  "potential": "high, medium, or low — based on project scale",
  "notes": "Specific project details — number of units, project name, timeline, location — why they need cabinets"
}`;
}

function buildAutoPrompt(area) {
  return `You are a lead researcher for Alon's Kitchens, a custom kitchen cabinet company based in South Florida (phone: 954-859-9046). Search the web RIGHT NOW for the highest-quality leads in ${area}, Florida — people or businesses that are actively in the market for kitchen cabinets or remodeling in 2025-2026.

Run multiple searches across these channels:
- Google Maps: "kitchen remodeling ${area} FL" → extract real contractor names, phones, ratings
- Nextdoor/Facebook: "${area} Florida kitchen remodel recommendation 2025" → find homeowner posts
- Reddit: "reddit ${area} OR south florida kitchen cabinet 2025"
- Houzz: "houzz ${area} Florida kitchen remodel professional"
- New construction: "${area} FL new homes developer 2025"
- Permits: "${area} Florida kitchen permit 2025"

Be SPECIFIC. Extract REAL names, REAL phone numbers, REAL websites. Do NOT fabricate data.

Return ONLY a raw JSON array of 5 leads (no markdown, no preamble):
[
  {
    "name": "Real name or business",
    "phone": "Real number or empty string",
    "email": "Real email or empty string",
    "website": "Real URL or empty string",
    "area": "${area}",
    "type": "Homeowner | Contractor | Developer",
    "source": "Exact source (e.g. Google Maps, Nextdoor, Reddit r/southflorida)",
    "potential": "high | medium | low",
    "notes": "Specific reason this is a good lead — project details, budget, review count, etc."
  }
]`;
}

// ── STYLES ───────────────────────────────────────────────────────────────────
const STATUS_STYLES = {
  new:       { bg:"#EEF2FF", color:"#3730A3", dot:"#6366F1" },
  contacted: { bg:"#FEF9C3", color:"#854D0E", dot:"#EAB308" },
  qualified: { bg:"#DCFCE7", color:"#166534", dot:"#22C55E" },
  closed:    { bg:"#FEE2E2", color:"#991B1B", dot:"#EF4444" },
};
const SUP_STATUS = {
  active:   { bg:"#DCFCE7", color:"#166534" },
  pending:  { bg:"#FEF9C3", color:"#854D0E" },
  inactive: { bg:"#F1F5F9", color:"#64748B" },
};
const POTENTIAL_STYLES = {
  high:   { bg:"#DCFCE7", color:"#166534" },
  medium: { bg:"#FEF9C3", color:"#854D0E" },
  low:    { bg:"#F1F5F9", color:"#64748B" },
};
const inputStyle = { width:"100%", padding:"9px 12px", border:"1.5px solid #E2E8F0", borderRadius:8, fontSize:13, fontFamily:"inherit", color:"#0F172A", background:"#F8FAFC", outline:"none" };
const labelStyle = { fontSize:11, fontWeight:600, color:"#64748B", display:"block", marginBottom:5, letterSpacing:0.3 };

const sourceIcon = s => ({ Facebook:"📘", Nextdoor:"🏡", Reddit:"🔴", Houzz:"🏠", Instagram:"📸", "Google Maps":"📍", LinkedIn:"💼", "Permit Records":"📋", "Auto-Scan":"🤖", Angi:"🔧", "HomeAdvisor":"🔧", BBB:"⭐" }[s] || "🔗");

// ── SMALL COMPONENTS ─────────────────────────────────────────────────────────
const Dot = ({s}) => <span style={{width:7,height:7,borderRadius:"50%",background:s?.dot||"#ccc",display:"inline-block",marginRight:5}}/>;
const StatusBadge = ({status}) => { const s=STATUS_STYLES[status]||{}; return <span style={{background:s.bg,color:s.color,padding:"3px 10px",borderRadius:20,fontSize:11,fontWeight:700,display:"inline-flex",alignItems:"center"}}><Dot s={s}/>{status?.charAt(0).toUpperCase()+status?.slice(1)}</span>; };
const TypePill = ({type}) => { const m={Homeowner:{bg:"#EFF6FF",color:"#1D4ED8"},Contractor:{bg:"#FDF4FF",color:"#7E22CE"},Developer:{bg:"#FFF7ED",color:"#C2410C"}}; const s=m[type]||{bg:"#F1F5F9",color:"#64748B"}; return <span style={{background:s.bg,color:s.color,padding:"2px 9px",borderRadius:20,fontSize:11,fontWeight:600}}>{type}</span>; };
const PotentialBadge = ({p}) => { const s=POTENTIAL_STYLES[p]||POTENTIAL_STYLES.low; return <span style={{...s,padding:"2px 9px",borderRadius:10,fontSize:11,fontWeight:600}}>{p} potential</span>; };

function Input({label,value,onChange,type="text",placeholder=""}) { return <div><label style={labelStyle}>{label}</label><input type={type} value={value} onChange={onChange} placeholder={placeholder} style={inputStyle}/></div>; }
function Select({label,value,onChange,options}) { return <div><label style={labelStyle}>{label}</label><select value={value} onChange={onChange} style={{...inputStyle}}>{options.map(o=><option key={o}>{o}</option>)}</select></div>; }
function Textarea({label,value,onChange,rows=3}) { return <div><label style={labelStyle}>{label}</label><textarea value={value} onChange={onChange} rows={rows} style={{...inputStyle,resize:"vertical",lineHeight:1.6}}/></div>; }

function Modal({title,onClose,children,width=540}) {
  return <div style={{position:"fixed",inset:0,background:"rgba(15,23,42,0.55)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:1000,padding:20}}>
    <div style={{background:"#fff",borderRadius:16,padding:28,width,maxWidth:"100%",boxShadow:"0 24px 80px rgba(0,0,0,0.22)",maxHeight:"90vh",overflowY:"auto"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
        <div style={{fontWeight:700,fontSize:16,color:"#0F172A"}}>{title}</div>
        <button onClick={onClose} style={{background:"none",border:"none",fontSize:22,cursor:"pointer",color:"#94A3B8",lineHeight:1}}>×</button>
      </div>
      {children}
    </div>
  </div>;
}

function Spinner({label=""}) {
  return <div style={{display:"flex",flexDirection:"column",alignItems:"center",padding:"32px 0",gap:12}}>
    <div style={{width:32,height:32,border:"3px solid #E2E8F0",borderTop:"3px solid #92400E",borderRadius:"50%",animation:"spin .7s linear infinite"}}/>
    {label&&<div style={{fontSize:12,color:"#94A3B8",fontWeight:500}}>{label}</div>}
  </div>;
}

function Toast({toast}) {
  if (!toast) return null;
  return <div style={{position:"fixed",top:22,left:"50%",transform:"translateX(-50%)",background:toast.ok?"#166534":"#991B1B",color:"#fff",padding:"11px 26px",borderRadius:40,zIndex:9999,fontWeight:600,fontSize:13,boxShadow:"0 8px 30px rgba(0,0,0,0.18)"}}>{toast.msg}</div>;
}

function StatCard({icon,label,value,color}) {
  return <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:12,padding:"18px 20px",display:"flex",alignItems:"center",gap:14}}>
    <div style={{width:44,height:44,borderRadius:10,background:color+"22",display:"flex",alignItems:"center",justifyContent:"center",fontSize:20}}>{icon}</div>
    <div><div style={{fontSize:26,fontWeight:800,color:"#0F172A",lineHeight:1}}>{value}</div><div style={{fontSize:12,color:"#94A3B8",marginTop:4}}>{label}</div></div>
  </div>;
}

function PulsingDot() {
  return <span style={{display:"inline-block",width:8,height:8,borderRadius:"50%",background:"#22C55E",marginRight:6,boxShadow:"0 0 0 0 rgba(34,197,94,0.4)",animation:"pulse 2s infinite"}}/>;
}

// ── LEAD CARD ─────────────────────────────────────────────────────────────────
function LeadCard({lead, onImport, onMessage, imported=false}) {
  return (
    <div style={{background:"#fff",border:`1.5px solid ${imported?"#E2E8F0":"#BBF7D0"}`,borderRadius:12,padding:16,display:"flex",gap:14,alignItems:"flex-start",opacity:imported?.65:1,transition:"opacity .2s"}}>
      <div style={{flex:1,minWidth:0}}>
        <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",marginBottom:6}}>
          <span style={{fontWeight:700,fontSize:14,color:"#0F172A"}}>{lead.name}</span>
          <TypePill type={lead.type}/>
          <PotentialBadge p={lead.potential}/>
          {imported&&<span style={{background:"#F1F5F9",color:"#94A3B8",padding:"2px 8px",borderRadius:10,fontSize:11,fontWeight:600}}>✓ Imported</span>}
        </div>
        <div style={{display:"flex",gap:14,flexWrap:"wrap",fontSize:12,color:"#64748B",marginBottom:8}}>
          {lead.source&&<span>{sourceIcon(lead.source.split(" ")[0])} {lead.source}</span>}
          {lead.phone&&<span>📞 {lead.phone}</span>}
          {lead.email&&<span>✉️ {lead.email}</span>}
          {lead.website&&<a href={lead.website} target="_blank" rel="noreferrer" style={{color:"#3B82F6",fontSize:12}}>🌐 Website</a>}
          {lead.rating&&<span>⭐ {lead.rating}</span>}
          {lead.area&&<span>📍 {lead.area}</span>}
        </div>
        <div style={{fontSize:12,color:"#475569",lineHeight:1.6,background:"#F8FAFC",padding:"8px 12px",borderRadius:8,borderLeft:"3px solid #D97706"}}>
          💡 {lead.notes}
        </div>
      </div>
      {!imported&&(
        <div style={{display:"flex",flexDirection:"column",gap:6,minWidth:80}}>
          {onImport&&<button onClick={onImport} style={{background:"#DCFCE7",color:"#166534",border:"none",borderRadius:8,padding:"8px 12px",fontWeight:700,cursor:"pointer",fontSize:12,fontFamily:"inherit",whiteSpace:"nowrap"}}>+ Import</button>}
          {onMessage&&<button onClick={onMessage} style={{background:"#DBEAFE",color:"#1D4ED8",border:"none",borderRadius:8,padding:"7px 10px",fontWeight:600,cursor:"pointer",fontSize:11,fontFamily:"inherit"}}>✉️ Draft</button>}
        </div>
      )}
    </div>
  );
}

// ── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const [tab, setTab] = useState("dashboard");

  const [leads, setLeads]           = useState(() => store.get(STORAGE_KEY)   || SEED_LEADS);
  const [suppliers, setSuppliers]   = useState(() => store.get(SUPPLIERS_KEY) || SEED_SUPPLIERS);
  const [autoLeads, setAutoLeads]   = useState(() => store.get(AUTOLEADS_KEY) || []);
  const [lastAutoRun, setLastAutoRun] = useState(() => store.get(LAST_AUTO_KEY) || null);

  const [toast, setToast]           = useState(null);
  const [leadSearch, setLeadSearch] = useState("");
  const [leadTypeFilter, setLeadTypeFilter]     = useState("All");
  const [leadStatusFilter, setLeadStatusFilter] = useState("All");
  const [showAddLead, setShowAddLead] = useState(false);
  const [editLead, setEditLead]     = useState(null);
  const [newLead, setNewLead]       = useState({name:"",phone:"",email:"",type:"Homeowner",area:"Boca Raton",status:"new",source:"Manual",notes:""});

  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [editSupplier, setEditSupplier] = useState(null);
  const [newSupplier, setNewSupplier] = useState({name:"",contact:"",phone:"",email:"",category:"Hardware",status:"active",notes:""});
  const [supplierSearch, setSupplierSearch] = useState("");

  // Find Leads tab
  const [findArea, setFindArea]     = useState("Boca Raton");
  const [findType, setFindType]     = useState("Contractors");
  const [findResults, setFindResults] = useState([]);
  const [findLoading, setFindLoading] = useState(false);
  const [findLog, setFindLog]       = useState("");

  // Auto scan
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [autoScanning, setAutoScanning] = useState(false);
  const [autoProgress, setAutoProgress] = useState({current:0,total:0,area:""});
  const [nextScanIn, setNextScanIn] = useState("");
  const autoTimerRef = useRef(null);
  const countdownRef = useRef(null);

  // Message modal
  const [msgLead, setMsgLead]       = useState(null);
  const [msgText, setMsgText]       = useState("");
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgCopied, setMsgCopied]   = useState(false);

  const notify = (msg, ok=true) => { setToast({msg,ok}); setTimeout(()=>setToast(null),3500); };

  useEffect(()=>{ store.set(STORAGE_KEY,   leads);      }, [leads]);
  useEffect(()=>{ store.set(SUPPLIERS_KEY, suppliers);  }, [suppliers]);
  useEffect(()=>{ store.set(AUTOLEADS_KEY, autoLeads);  }, [autoLeads]);
  useEffect(()=>{ store.set(LAST_AUTO_KEY, lastAutoRun);}, [lastAutoRun]);

  // ── API helper ──────────────────────────────────────────────────────────────
  const callClaude = async (prompt) => {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1000,
        tools: [{ type: "web_search_20250305", name: "web_search" }],
        messages: [{ role: "user", content: prompt }]
      })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error.message || "API error");
    const text = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("\n");
    return text;
  };

  const parseLeadsFromText = (text) => {
    const clean = text.replace(/```json/g,"").replace(/```/g,"").trim();
    const s = clean.indexOf("["), e = clean.lastIndexOf("]");
    if (s === -1 || e === -1) return [];
    try { return JSON.parse(clean.slice(s, e+1)); } catch { return []; }
  };

  // ── Auto scan ───────────────────────────────────────────────────────────────
  const runAutoScan = useCallback(async () => {
    if (autoScanning) return;
    setAutoScanning(true);
    const now = new Date().toISOString();
    setLastAutoRun(now);
    const found = [];
    for (let i = 0; i < AUTO_SEARCH_AREAS.length; i++) {
      const area = AUTO_SEARCH_AREAS[i];
      setAutoProgress({ current: i+1, total: AUTO_SEARCH_AREAS.length, area });
      try {
        const text = await callClaude(buildAutoPrompt(area));
        const leads = parseLeadsFromText(text);
        leads.forEach(r => found.push({ ...r, id: Date.now()+Math.random(), scanDate: now, imported: false }));
      } catch {}
      await new Promise(r => setTimeout(r, 1200));
    }
    setAutoLeads(prev => [...found, ...prev].slice(0, 300));
    setAutoScanning(false);
    setAutoProgress({ current:0, total:0, area:"" });
    if (found.length > 0) notify(`🔍 Found ${found.length} leads across South FL & Tampa!`);
    else notify("Scan complete — try again or check API connection.", false);
  }, [autoScanning]);

  // ── Countdown ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const tick = () => {
      if (!lastAutoRun) { setNextScanIn("Ready"); return; }
      const diff = new Date(lastAutoRun).getTime() + AUTO_INTERVAL_MS - Date.now();
      if (diff <= 0) { setNextScanIn("Ready"); return; }
      const h = Math.floor(diff/3600000), m = Math.floor((diff%3600000)/60000), s = Math.floor((diff%60000)/1000);
      setNextScanIn(`${h}h ${m}m ${s}s`);
    };
    tick();
    countdownRef.current = setInterval(tick, 1000);
    return () => clearInterval(countdownRef.current);
  }, [lastAutoRun]);

  useEffect(() => {
    if (!autoEnabled) { clearTimeout(autoTimerRef.current); return; }
    const last = store.get(LAST_AUTO_KEY);
    const delay = last ? Math.max(0, new Date(last).getTime() + AUTO_INTERVAL_MS - Date.now()) : 0;
    autoTimerRef.current = setTimeout(async () => {
      await runAutoScan();
      autoTimerRef.current = setInterval(runAutoScan, AUTO_INTERVAL_MS);
    }, delay);
    return () => { clearTimeout(autoTimerRef.current); clearInterval(autoTimerRef.current); };
  }, [autoEnabled, runAutoScan]);

  // ── Manual find ─────────────────────────────────────────────────────────────
  const runFindLeads = async () => {
    setFindLoading(true); setFindResults([]); setFindLog("");
    const promptMap = { Contractors: buildContractorPrompt, Homeowners: buildHomeownerPrompt, Developers: buildDeveloperPrompt };
    const builder = promptMap[findType] || buildContractorPrompt;
    setFindLog(`Searching ${findType.toLowerCase()} in ${findArea}...`);
    try {
      const text = await callClaude(builder(findArea));
      const results = parseLeadsFromText(text);
      if (results.length > 0) {
        setFindResults(results);
        setFindLog(`Found ${results.length} leads in ${findArea}.`);
      } else {
        setFindLog("No structured results returned. Raw response below:");
        setFindResults([{ name:"Raw AI Response", phone:"", email:"", website:"", area:findArea, type:findType.slice(0,-1), source:"AI", potential:"medium", notes:text.slice(0,400) }]);
      }
    } catch (err) {
      setFindLog("Search failed: " + err.message);
      notify("Search failed. Check your API connection.", false);
    }
    setFindLoading(false);
  };

  const importLead = (lead, fromAuto=false) => {
    if (leads.find(l => l.name === lead.name)) return notify("Already imported.", false);
    setLeads(p => [...p, { ...lead, id: Date.now(), status:"new", date: new Date().toISOString().split("T")[0] }]);
    if (fromAuto) setAutoLeads(p => p.map(al => al.id === lead.id ? {...al, imported:true} : al));
    notify(`Imported: ${lead.name}`);
  };

  // ── Lead CRUD ────────────────────────────────────────────────────────────────
  const filteredLeads = useMemo(() => leads.filter(l => {
    const q = leadSearch.toLowerCase();
    return (!q || l.name.toLowerCase().includes(q) || (l.area||"").toLowerCase().includes(q) || (l.email||"").toLowerCase().includes(q))
      && (leadTypeFilter==="All" || l.type===leadTypeFilter)
      && (leadStatusFilter==="All" || l.status===leadStatusFilter);
  }), [leads, leadSearch, leadTypeFilter, leadStatusFilter]);

  const saveLead    = () => { if(!newLead.name.trim()||!newLead.phone.trim()) return notify("Name and phone required.",false); setLeads(p=>[...p,{...newLead,id:Date.now(),date:new Date().toISOString().split("T")[0]}]); setNewLead({name:"",phone:"",email:"",type:"Homeowner",area:"Boca Raton",status:"new",source:"Manual",notes:""}); setShowAddLead(false); notify("Lead added."); };
  const updateLead  = () => { setLeads(p=>p.map(l=>l.id===editLead.id?{...editLead}:l)); setEditLead(null); notify("Lead updated."); };
  const deleteLead  = id => { setLeads(p=>p.filter(l=>l.id!==id)); notify("Lead removed.",false); };

  // ── Supplier CRUD ────────────────────────────────────────────────────────────
  const filteredSuppliers = useMemo(() => { const q=supplierSearch.toLowerCase(); return !q?suppliers:suppliers.filter(s=>s.name.toLowerCase().includes(q)||s.category.toLowerCase().includes(q)||s.contact.toLowerCase().includes(q)); }, [suppliers, supplierSearch]);
  const saveSupplier   = () => { if(!newSupplier.name.trim()) return notify("Name required.",false); setSuppliers(p=>[...p,{...newSupplier,id:Date.now(),lastContact:new Date().toISOString().split("T")[0]}]); setNewSupplier({name:"",contact:"",phone:"",email:"",category:"Hardware",status:"active",notes:""}); setShowAddSupplier(false); notify("Supplier added."); };
  const updateSupplier = () => { setSuppliers(p=>p.map(s=>s.id===editSupplier.id?{...editSupplier}:s)); setEditSupplier(null); notify("Supplier updated."); };
  const deleteSupplier = id => { setSuppliers(p=>p.filter(s=>s.id!==id)); notify("Supplier removed.",false); };

  // ── Message ──────────────────────────────────────────────────────────────────
  const generateMsg = async lead => {
    setMsgLead(lead); setMsgText(""); setMsgLoading(true);
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method:"POST",
        headers:{"Content-Type":"application/json","anthropic-version":"2023-06-01"},
        body: JSON.stringify({
          model: MODEL, max_tokens: 300,
          messages: [{role:"user", content:`Write a short, warm, professional outreach message (under 90 words) from Alon's Kitchens — a South Florida custom kitchen cabinet and remodeling company (phone: 954-859-9046, alonskitchen.com).

Recipient: ${lead.name}
Type: ${lead.type}
Area: ${lead.area}
Found via: ${lead.source||""}
Details: ${lead.notes||""}
${lead.website?`Website: ${lead.website}`:""}

Tailor the message to what you know about them. For contractors, emphasize wholesale pricing and reliable supply. For homeowners, emphasize quality and free consultation. For developers, emphasize volume capability and fast turnaround. No subject line, no bullet points.`}]
        })
      });
      const data = await res.json();
      setMsgText(data.content?.[0]?.text || "Error generating message.");
    } catch { setMsgText("Error. Please try again."); }
    setMsgLoading(false);
  };

  const stats = useMemo(() => ({
    total: leads.length,
    new: leads.filter(l=>l.status==="new").length,
    qualified: leads.filter(l=>l.status==="qualified").length,
    contractors: leads.filter(l=>l.type==="Contractor"||l.type==="Developer").length,
    homeowners: leads.filter(l=>l.type==="Homeowner").length,
    autoNew: autoLeads.filter(al=>!al.imported).length,
    suppliers: suppliers.length,
  }), [leads, autoLeads, suppliers]);

  const TABS = [["dashboard","📊","Dashboard"],["leads","👥","Leads"],["find","🔍","Find Leads"],["auto","🤖","Auto-Scan"],["suppliers","🏭","Suppliers"]];
  const nl = newLead, snl = v => setNewLead(p=>({...p,...v}));
  const ns = newSupplier, sns = v => setNewSupplier(p=>({...p,...v}));

  return (
    <div style={{fontFamily:"'Inter','Segoe UI',sans-serif",background:"#F1F5F9",minHeight:"100vh"}}>
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes pulse{0%{box-shadow:0 0 0 0 rgba(34,197,94,.4)}70%{box-shadow:0 0 0 8px rgba(34,197,94,0)}100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}}
        *{box-sizing:border-box} button:hover{opacity:.85}
        select:focus,input:focus,textarea:focus{border-color:#92400E!important;outline:none}
        a{text-decoration:none}
      `}</style>
      <Toast toast={toast}/>

      {/* HEADER */}
      <div style={{background:"linear-gradient(135deg,#1C0A00 0%,#3B1A00 55%,#92400E 100%)",padding:"20px 28px",display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:12}}>
        <div>
          <div style={{fontSize:10,letterSpacing:5,color:"#D97706",textTransform:"uppercase",fontWeight:600,marginBottom:3}}>Alon's Kitchens · South Florida</div>
          <div style={{fontSize:22,fontWeight:800,color:"#FFFAF5",letterSpacing:-.5}}>Lead Generation Hub</div>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
          {autoEnabled&&<div style={{background:"rgba(255,255,255,.12)",borderRadius:20,padding:"6px 14px",fontSize:12,color:"#D97706",fontWeight:600,display:"flex",alignItems:"center"}}><PulsingDot/>Next scan: {nextScanIn}</div>}
          {tab==="leads"&&<button onClick={()=>setShowAddLead(true)} style={{background:"#D97706",color:"#fff",border:"none",borderRadius:8,padding:"9px 18px",fontWeight:700,cursor:"pointer",fontSize:13,fontFamily:"inherit"}}>+ Add Lead</button>}
          {tab==="suppliers"&&<button onClick={()=>setShowAddSupplier(true)} style={{background:"#D97706",color:"#fff",border:"none",borderRadius:8,padding:"9px 18px",fontWeight:700,cursor:"pointer",fontSize:13,fontFamily:"inherit"}}>+ Add Supplier</button>}
        </div>
      </div>

      {/* NAV */}
      <div style={{background:"#fff",borderBottom:"1px solid #E2E8F0",display:"flex",paddingLeft:16,overflowX:"auto"}}>
        {TABS.map(([key,icon,label])=>(
          <button key={key} onClick={()=>setTab(key)} style={{background:"none",border:"none",padding:"13px 16px",cursor:"pointer",fontFamily:"inherit",fontWeight:600,fontSize:13,color:tab===key?"#92400E":"#94A3B8",borderBottom:tab===key?"2.5px solid #92400E":"2.5px solid transparent",marginBottom:-1,letterSpacing:.2,whiteSpace:"nowrap",position:"relative"}}>
            {icon} {label}
            {key==="auto"&&stats.autoNew>0&&<span style={{position:"absolute",top:8,right:2,background:"#EF4444",color:"#fff",borderRadius:10,fontSize:10,fontWeight:700,padding:"1px 5px",minWidth:16,textAlign:"center"}}>{stats.autoNew}</span>}
          </button>
        ))}
      </div>

      <div style={{maxWidth:1020,margin:"0 auto",padding:"22px 18px 60px"}}>

        {/* ── DASHBOARD ── */}
        {tab==="dashboard"&&(
          <div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(155px,1fr))",gap:12,marginBottom:20}}>
              <StatCard icon="👥" label="Total Leads"       value={stats.total}       color="#6366F1"/>
              <StatCard icon="🆕" label="New Leads"         value={stats.new}         color="#F59E0B"/>
              <StatCard icon="✅" label="Qualified"         value={stats.qualified}   color="#22C55E"/>
              <StatCard icon="🏠" label="Homeowners"        value={stats.homeowners}  color="#0EA5E9"/>
              <StatCard icon="🔨" label="B2B Leads"         value={stats.contractors} color="#A855F7"/>
              <StatCard icon="🤖" label="Auto-Scan Queue"   value={stats.autoNew}     color="#92400E"/>
            </div>

            <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:14,padding:20,marginBottom:16}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:12}}>
                <div>
                  <div style={{fontWeight:700,fontSize:14,color:"#0F172A",display:"flex",alignItems:"center",gap:8}}><PulsingDot/>Live Lead Scanner</div>
                  <div style={{fontSize:12,color:"#94A3B8",marginTop:4}}>Uses real web search to find contractors on Google Maps, homeowners on Nextdoor/Reddit, and developers via permit records — across 9 South FL & Tampa areas</div>
                </div>
                <div style={{display:"flex",gap:10}}>
                  <button onClick={runAutoScan} disabled={autoScanning} style={{background:autoScanning?"#E2E8F0":"#92400E",color:autoScanning?"#94A3B8":"#fff",border:"none",borderRadius:8,padding:"9px 18px",fontWeight:700,cursor:autoScanning?"default":"pointer",fontSize:13,fontFamily:"inherit",boxShadow:autoScanning?"none":"0 4px 12px rgba(146,64,14,.25)"}}>
                    {autoScanning?`Scanning ${autoProgress.area}…`:"▶ Scan Now"}
                  </button>
                  <button onClick={()=>setAutoEnabled(p=>!p)} style={{background:autoEnabled?"#DCFCE7":"#FEE2E2",color:autoEnabled?"#166534":"#991B1B",border:"none",borderRadius:8,padding:"9px 16px",fontWeight:700,cursor:"pointer",fontSize:13,fontFamily:"inherit"}}>
                    {autoEnabled?"🟢 Auto ON":"🔴 Auto OFF"}
                  </button>
                </div>
              </div>
              {autoScanning&&(
                <div style={{marginTop:14}}>
                  <div style={{height:5,background:"#F1F5F9",borderRadius:4,overflow:"hidden"}}>
                    <div style={{height:"100%",background:"linear-gradient(90deg,#92400E,#D97706)",borderRadius:4,width:`${(autoProgress.current/autoProgress.total)*100}%`,transition:"width .4s"}}/>
                  </div>
                  <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:10}}>
                    {AUTO_SEARCH_AREAS.map((a,i)=>(
                      <span key={a} style={{fontSize:11,padding:"3px 10px",borderRadius:20,background:i<autoProgress.current?"#DCFCE7":i===autoProgress.current-1?"#FEF3C7":"#F1F5F9",color:i<autoProgress.current?"#166534":i===autoProgress.current-1?"#92400E":"#94A3B8",fontWeight:600}}>
                        {i<autoProgress.current?"✓ ":i===autoProgress.current-1?"⟳ ":""}{a}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
              <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:14,padding:20}}>
                <div style={{fontWeight:700,fontSize:14,color:"#0F172A",marginBottom:14}}>Recent Leads</div>
                {leads.slice().reverse().slice(0,6).map(l=>(
                  <div key={l.id} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"9px 0",borderBottom:"1px solid #F1F5F9"}}>
                    <div><div style={{fontWeight:600,fontSize:13,color:"#0F172A"}}>{l.name}</div><div style={{fontSize:11,color:"#94A3B8",marginTop:2}}>{sourceIcon(l.source)} {l.area}</div></div>
                    <StatusBadge status={l.status}/>
                  </div>
                ))}
                {leads.length===0&&<div style={{color:"#CBD5E1",fontSize:13,textAlign:"center",padding:"20px 0"}}>No leads yet.</div>}
              </div>
              <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:14,padding:20}}>
                <div style={{fontWeight:700,fontSize:14,color:"#0F172A",marginBottom:12}}>What We Search</div>
                {[
                  ["📍","Google Maps","Real contractor listings with phone, rating, reviews"],
                  ["🏡","Nextdoor","Homeowners asking for remodel recommendations"],
                  ["🔴","Reddit","r/southflorida, r/tampa kitchen remodel posts"],
                  ["🏠","Houzz","Active homeowners planning renovations"],
                  ["📋","Permit Records","Kitchen permits filed in county records"],
                  ["💼","LinkedIn","Developers with active residential projects"],
                  ["🔧","Angi / BBB","Contractors with verified reviews"],
                ].map(([icon,name,desc])=>(
                  <div key={name} style={{display:"flex",gap:10,padding:"7px 0",borderBottom:"1px solid #F8FAFC",alignItems:"flex-start"}}>
                    <span style={{fontSize:16,minWidth:22}}>{icon}</span>
                    <div><div style={{fontWeight:600,fontSize:12,color:"#0F172A"}}>{name}</div><div style={{fontSize:11,color:"#94A3B8"}}>{desc}</div></div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── FIND LEADS ── */}
        {tab==="find"&&(
          <div>
            <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:14,padding:20,marginBottom:20}}>
              <div style={{fontWeight:700,fontSize:15,color:"#0F172A",marginBottom:4}}>Real-Time Lead Search</div>
              <div style={{fontSize:12,color:"#94A3B8",marginBottom:16}}>AI searches Google Maps, Nextdoor, Reddit, Houzz, Permit Records & more to find real leads with actual contact info</div>
              <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"flex-end"}}>
                <div style={{flex:"0 0 170px"}}>
                  <label style={labelStyle}>Lead Type</label>
                  <div style={{display:"flex",gap:6}}>
                    {["Contractors","Homeowners","Developers"].map(t=>(
                      <button key={t} onClick={()=>setFindType(t)} style={{flex:1,background:findType===t?"#92400E":"#F8FAFC",color:findType===t?"#fff":"#475569",border:`1.5px solid ${findType===t?"#92400E":"#E2E8F0"}`,borderRadius:8,padding:"8px 4px",fontWeight:600,cursor:"pointer",fontSize:12,fontFamily:"inherit",transition:"all .15s"}}>
                        {t==="Contractors"?"🔨":t==="Homeowners"?"🏠":"🏗️"} {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{flex:"0 0 180px"}}><Select label="City / Area" value={findArea} onChange={e=>setFindArea(e.target.value)} options={AREAS}/></div>
                <button onClick={runFindLeads} disabled={findLoading} style={{background:findLoading?"#E2E8F0":"#92400E",color:findLoading?"#94A3B8":"#fff",border:"none",borderRadius:8,padding:"10px 26px",fontWeight:700,cursor:findLoading?"default":"pointer",fontSize:14,fontFamily:"inherit",height:40,alignSelf:"flex-end",boxShadow:findLoading?"none":"0 4px 14px rgba(146,64,14,.3)"}}>
                  {findLoading?"Searching…":"Search →"}
                </button>
              </div>

              {findType==="Contractors"&&<div style={{marginTop:12,fontSize:12,color:"#64748B",background:"#F8FAFC",padding:"10px 14px",borderRadius:8}}>🔍 Will search: Google Maps listings · Houzz pro directory · Angi/HomeAdvisor · Facebook business pages · BBB directory</div>}
              {findType==="Homeowners"&&<div style={{marginTop:12,fontSize:12,color:"#64748B",background:"#F8FAFC",padding:"10px 14px",borderRadius:8}}>🔍 Will search: Nextdoor recommendation posts · Reddit local subs · Houzz project boards · Facebook neighborhood groups · County permit filings</div>}
              {findType==="Developers"&&<div style={{marginTop:12,fontSize:12,color:"#64748B",background:"#F8FAFC",padding:"10px 14px",borderRadius:8}}>🔍 Will search: County permit records · New construction listings · LinkedIn company pages · NAHB/HBA directories · Local news</div>}
            </div>

            {findLoading&&<Spinner label={`Searching for ${findType.toLowerCase()} in ${findArea}…`}/>}

            {!findLoading&&findLog&&<div style={{fontSize:12,color:"#64748B",marginBottom:10,padding:"8px 14px",background:"#F8FAFC",borderRadius:8,border:"1px solid #E2E8F0"}}>{findLog}</div>}

            {!findLoading&&findResults.length>0&&(
              <div>
                <div style={{fontWeight:700,fontSize:14,color:"#0F172A",marginBottom:12}}>{findResults.length} leads found in {findArea}</div>
                <div style={{display:"grid",gap:10}}>
                  {findResults.map((r,i)=>(
                    <LeadCard key={i} lead={r}
                      onImport={()=>importLead(r)}
                      onMessage={()=>generateMsg(r)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── AUTO-SCAN ── */}
        {tab==="auto"&&(
          <div>
            <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:14,padding:20,marginBottom:16}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:12}}>
                <div>
                  <div style={{fontWeight:700,fontSize:15,color:"#0F172A",display:"flex",alignItems:"center",gap:8}}><PulsingDot/>Automatic Lead Scanner</div>
                  <div style={{fontSize:12,color:"#94A3B8",marginTop:4}}>Runs every 5 hours across {AUTO_SEARCH_AREAS.length} areas · Uses real web search · Finds contractors, homeowners & developers</div>
                  {lastAutoRun&&<div style={{fontSize:11,color:"#94A3B8",marginTop:4}}>Last run: {new Date(lastAutoRun).toLocaleString()}</div>}
                </div>
                <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
                  <div style={{fontSize:12,background:"#F8FAFC",border:"1px solid #E2E8F0",padding:"8px 14px",borderRadius:8,color:"#475569"}}>⏱ Next: <strong style={{color:"#92400E"}}>{nextScanIn}</strong></div>
                  <button onClick={runAutoScan} disabled={autoScanning} style={{background:autoScanning?"#E2E8F0":"#92400E",color:autoScanning?"#94A3B8":"#fff",border:"none",borderRadius:8,padding:"9px 20px",fontWeight:700,cursor:autoScanning?"default":"pointer",fontSize:13,fontFamily:"inherit",boxShadow:autoScanning?"none":"0 4px 12px rgba(146,64,14,.25)"}}>
                    {autoScanning?`Scanning ${autoProgress.area}…`:"▶ Run Now"}
                  </button>
                  <button onClick={()=>setAutoEnabled(p=>!p)} style={{background:autoEnabled?"#DCFCE7":"#FEE2E2",color:autoEnabled?"#166534":"#991B1B",border:"none",borderRadius:8,padding:"9px 16px",fontWeight:700,cursor:"pointer",fontSize:13,fontFamily:"inherit"}}>
                    {autoEnabled?"🟢 Auto ON":"🔴 Auto OFF"}
                  </button>
                </div>
              </div>
              {autoScanning&&(
                <div style={{marginTop:14}}>
                  <div style={{height:5,background:"#F1F5F9",borderRadius:4,overflow:"hidden"}}>
                    <div style={{height:"100%",background:"linear-gradient(90deg,#92400E,#D97706)",borderRadius:4,width:`${(autoProgress.current/autoProgress.total)*100}%`,transition:"width .5s"}}/>
                  </div>
                  <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:10}}>
                    {AUTO_SEARCH_AREAS.map((a,i)=>(
                      <span key={a} style={{fontSize:11,padding:"3px 10px",borderRadius:20,background:i<autoProgress.current?"#DCFCE7":i===autoProgress.current-1?"#FEF3C7":"#F1F5F9",color:i<autoProgress.current?"#166534":i===autoProgress.current-1?"#92400E":"#94A3B8",fontWeight:600}}>
                        {i<autoProgress.current?"✓ ":i===autoProgress.current-1?"⟳ ":""}{a}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {autoLeads.length===0&&!autoScanning&&(
              <div style={{background:"#fff",border:"2px dashed #E2E8F0",borderRadius:14,padding:"56px 0",textAlign:"center"}}>
                <div style={{fontSize:48,marginBottom:12}}>🤖</div>
                <div style={{fontWeight:700,fontSize:17,color:"#0F172A",marginBottom:8}}>Ready to scan</div>
                <div style={{fontSize:13,color:"#94A3B8",marginBottom:24,maxWidth:360,margin:"0 auto 24px"}}>Click Run Now to search Google Maps, Nextdoor, Reddit, Houzz, and permit records across South FL & Tampa</div>
                <button onClick={runAutoScan} style={{background:"#92400E",color:"#fff",border:"none",borderRadius:10,padding:"13px 32px",fontWeight:700,cursor:"pointer",fontSize:15,fontFamily:"inherit",boxShadow:"0 6px 18px rgba(146,64,14,.3)"}}>▶ Start First Scan</button>
              </div>
            )}

            {autoLeads.length>0&&(
              <div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                  <div style={{fontWeight:700,fontSize:14,color:"#0F172A"}}>{autoLeads.filter(al=>!al.imported).length} unreviewed · {autoLeads.length} total</div>
                  <button onClick={()=>setAutoLeads([])} style={{background:"#FEE2E2",color:"#991B1B",border:"none",borderRadius:8,padding:"6px 14px",fontWeight:600,cursor:"pointer",fontSize:12,fontFamily:"inherit"}}>Clear All</button>
                </div>
                <div style={{display:"grid",gap:10}}>
                  {autoLeads.map((r,i)=>(
                    <LeadCard key={i} lead={r} imported={r.imported}
                      onImport={()=>importLead(r,true)}
                      onMessage={()=>generateMsg(r)}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── LEADS ── */}
        {tab==="leads"&&(
          <div>
            <div style={{display:"flex",gap:10,marginBottom:14,flexWrap:"wrap"}}>
              <input value={leadSearch} onChange={e=>setLeadSearch(e.target.value)} placeholder="Search by name, area, email…" style={{...inputStyle,flex:"1 1 200px",width:"auto"}}/>
              <select value={leadTypeFilter} onChange={e=>setLeadTypeFilter(e.target.value)} style={{...inputStyle,width:"auto",flex:"0 0 140px"}}>
                <option>All</option>{LEAD_TYPES.map(t=><option key={t}>{t}</option>)}
              </select>
              <select value={leadStatusFilter} onChange={e=>setLeadStatusFilter(e.target.value)} style={{...inputStyle,width:"auto",flex:"0 0 140px"}}>
                {["All","new","contacted","qualified","closed"].map(s=><option key={s}>{s}</option>)}
              </select>
            </div>
            <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:14,overflow:"hidden"}}>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead><tr style={{background:"#F8FAFC",borderBottom:"1px solid #E2E8F0"}}>
                  {["Name","Phone","Type","Area","Source","Status",""].map(h=>(
                    <th key={h} style={{padding:"12px 14px",textAlign:"left",fontSize:11,fontWeight:700,color:"#94A3B8",letterSpacing:.8,textTransform:"uppercase"}}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {filteredLeads.map(lead=>(
                    <tr key={lead.id} style={{borderBottom:"1px solid #F1F5F9"}}>
                      <td style={{padding:"12px 14px"}}><div style={{fontWeight:600,fontSize:13,color:"#0F172A"}}>{lead.name}</div>{lead.email&&<div style={{fontSize:11,color:"#94A3B8"}}>{lead.email}</div>}{lead.website&&<a href={lead.website} target="_blank" rel="noreferrer" style={{fontSize:11,color:"#3B82F6"}}>🌐 website</a>}</td>
                      <td style={{padding:"12px 14px",fontSize:13,color:"#475569"}}>{lead.phone}</td>
                      <td style={{padding:"12px 14px"}}><TypePill type={lead.type}/></td>
                      <td style={{padding:"12px 14px",fontSize:13,color:"#475569"}}>{lead.area}</td>
                      <td style={{padding:"12px 14px",fontSize:12,color:"#94A3B8"}}>{sourceIcon(lead.source)} {lead.source}</td>
                      <td style={{padding:"12px 14px"}}>
                        <select value={lead.status} onChange={e=>setLeads(p=>p.map(l=>l.id===lead.id?{...l,status:e.target.value}:l))} style={{fontSize:12,border:"1.5px solid #E2E8F0",borderRadius:6,padding:"4px 8px",background:"#F8FAFC",fontFamily:"inherit",cursor:"pointer"}}>
                          {["new","contacted","qualified","closed"].map(s=><option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td style={{padding:"12px 14px"}}>
                        <div style={{display:"flex",gap:5}}>
                          <button onClick={()=>generateMsg(lead)} style={{background:"#DBEAFE",color:"#1D4ED8",border:"none",borderRadius:6,padding:"5px 8px",fontSize:11,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}} title="Draft message">✉️</button>
                          <button onClick={()=>setEditLead({...lead})} style={{background:"#F1F5F9",color:"#475569",border:"none",borderRadius:6,padding:"5px 8px",fontSize:11,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}} title="Edit">✏️</button>
                          <button onClick={()=>deleteLead(lead.id)} style={{background:"#FEE2E2",color:"#B91C1C",border:"none",borderRadius:6,padding:"5px 8px",fontSize:11,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}} title="Delete">🗑️</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredLeads.length===0&&<div style={{textAlign:"center",padding:"44px 0",color:"#CBD5E1",fontSize:14}}>No leads found.</div>}
            </div>
          </div>
        )}

        {/* ── SUPPLIERS ── */}
        {tab==="suppliers"&&(
          <div>
            <input value={supplierSearch} onChange={e=>setSupplierSearch(e.target.value)} placeholder="Search suppliers…" style={{...inputStyle,marginBottom:14}}/>
            <div style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:14,overflow:"hidden"}}>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead><tr style={{background:"#F8FAFC",borderBottom:"1px solid #E2E8F0"}}>
                  {["Supplier","Contact","Phone / Email","Category","Status","Notes",""].map(h=>(
                    <th key={h} style={{padding:"12px 14px",textAlign:"left",fontSize:11,fontWeight:700,color:"#94A3B8",letterSpacing:.8,textTransform:"uppercase"}}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {filteredSuppliers.map(s=>(
                    <tr key={s.id} style={{borderBottom:"1px solid #F1F5F9"}}>
                      <td style={{padding:"12px 14px",fontWeight:600,fontSize:13,color:"#0F172A"}}>{s.name}</td>
                      <td style={{padding:"12px 14px",fontSize:13,color:"#475569"}}>{s.contact}</td>
                      <td style={{padding:"12px 14px"}}><div style={{fontSize:13,color:"#475569"}}>{s.phone}</div>{s.email&&<div style={{fontSize:11,color:"#94A3B8"}}>{s.email}</div>}</td>
                      <td style={{padding:"12px 14px"}}><span style={{background:"#F1F5F9",color:"#475569",padding:"3px 10px",borderRadius:20,fontSize:11,fontWeight:600}}>{s.category}</span></td>
                      <td style={{padding:"12px 14px"}}><span style={{...(SUP_STATUS[s.status]||{}),padding:"3px 10px",borderRadius:20,fontSize:11,fontWeight:700}}>{s.status?.charAt(0).toUpperCase()+s.status?.slice(1)}</span></td>
                      <td style={{padding:"12px 14px",fontSize:12,color:"#94A3B8",maxWidth:200}}>{s.notes}</td>
                      <td style={{padding:"12px 14px"}}><div style={{display:"flex",gap:5}}>
                        <button onClick={()=>setEditSupplier({...s})} style={{background:"#F1F5F9",color:"#475569",border:"none",borderRadius:6,padding:"5px 8px",fontSize:11,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}}>✏️</button>
                        <button onClick={()=>deleteSupplier(s.id)} style={{background:"#FEE2E2",color:"#B91C1C",border:"none",borderRadius:6,padding:"5px 8px",fontSize:11,fontWeight:600,cursor:"pointer",fontFamily:"inherit"}}>🗑️</button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredSuppliers.length===0&&<div style={{textAlign:"center",padding:"44px 0",color:"#CBD5E1",fontSize:14}}>No suppliers found.</div>}
            </div>
          </div>
        )}
      </div>

      {/* ── MODALS ── */}
      {(showAddLead||editLead)&&(
        <Modal title={editLead?"Edit Lead":"Add New Lead"} onClose={()=>{setShowAddLead(false);setEditLead(null);}}>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
            <Input label="Full Name *" value={editLead?editLead.name:nl.name} onChange={e=>editLead?setEditLead(p=>({...p,name:e.target.value})):snl({name:e.target.value})} placeholder="John Smith"/>
            <Input label="Phone *"     value={editLead?editLead.phone:nl.phone} onChange={e=>editLead?setEditLead(p=>({...p,phone:e.target.value})):snl({phone:e.target.value})}/>
            <Input label="Email"       value={editLead?editLead.email:nl.email} onChange={e=>editLead?setEditLead(p=>({...p,email:e.target.value})):snl({email:e.target.value})} type="email"/>
            <Input label="Website"     value={editLead?editLead.website||"":nl.website||""} onChange={e=>editLead?setEditLead(p=>({...p,website:e.target.value})):snl({website:e.target.value})} placeholder="https://"/>
            <Select label="Type"   value={editLead?editLead.type:nl.type}   onChange={e=>editLead?setEditLead(p=>({...p,type:e.target.value})):snl({type:e.target.value})}   options={LEAD_TYPES}/>
            <Select label="Area"   value={editLead?editLead.area:nl.area}   onChange={e=>editLead?setEditLead(p=>({...p,area:e.target.value})):snl({area:e.target.value})}   options={AREAS}/>
            <Select label="Source" value={editLead?editLead.source:nl.source} onChange={e=>editLead?setEditLead(p=>({...p,source:e.target.value})):snl({source:e.target.value})} options={SOURCES}/>
            <Select label="Status" value={editLead?editLead.status:nl.status} onChange={e=>editLead?setEditLead(p=>({...p,status:e.target.value})):snl({status:e.target.value})} options={["new","contacted","qualified","closed"]}/>
          </div>
          <div style={{marginTop:12}}><Textarea label="Notes" value={editLead?editLead.notes:nl.notes} onChange={e=>editLead?setEditLead(p=>({...p,notes:e.target.value})):snl({notes:e.target.value})}/></div>
          <div style={{display:"flex",gap:10,marginTop:18}}>
            <button onClick={editLead?updateLead:saveLead} style={{flex:1,background:"#92400E",color:"#fff",border:"none",borderRadius:8,padding:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",fontSize:13}}>{editLead?"Save Changes":"Add Lead"}</button>
            <button onClick={()=>{setShowAddLead(false);setEditLead(null);}} style={{flex:1,background:"#F1F5F9",color:"#64748B",border:"none",borderRadius:8,padding:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",fontSize:13}}>Cancel</button>
          </div>
        </Modal>
      )}

      {(showAddSupplier||editSupplier)&&(
        <Modal title={editSupplier?"Edit Supplier":"Add New Supplier"} onClose={()=>{setShowAddSupplier(false);setEditSupplier(null);}}>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
            <Input label="Company Name *" value={editSupplier?editSupplier.name:ns.name}       onChange={e=>editSupplier?setEditSupplier(p=>({...p,name:e.target.value})):sns({name:e.target.value})}/>
            <Input label="Contact Person"  value={editSupplier?editSupplier.contact:ns.contact} onChange={e=>editSupplier?setEditSupplier(p=>({...p,contact:e.target.value})):sns({contact:e.target.value})}/>
            <Input label="Phone"  value={editSupplier?editSupplier.phone:ns.phone}   onChange={e=>editSupplier?setEditSupplier(p=>({...p,phone:e.target.value})):sns({phone:e.target.value})}/>
            <Input label="Email"  value={editSupplier?editSupplier.email:ns.email}   onChange={e=>editSupplier?setEditSupplier(p=>({...p,email:e.target.value})):sns({email:e.target.value})} type="email"/>
            <Select label="Category" value={editSupplier?editSupplier.category:ns.category} onChange={e=>editSupplier?setEditSupplier(p=>({...p,category:e.target.value})):sns({category:e.target.value})} options={SUPPLIER_CATS}/>
            <Select label="Status"   value={editSupplier?editSupplier.status:ns.status}     onChange={e=>editSupplier?setEditSupplier(p=>({...p,status:e.target.value})):sns({status:e.target.value})}   options={["active","pending","inactive"]}/>
          </div>
          <div style={{marginTop:12}}><Textarea label="Notes" value={editSupplier?editSupplier.notes:ns.notes} onChange={e=>editSupplier?setEditSupplier(p=>({...p,notes:e.target.value})):sns({notes:e.target.value})}/></div>
          <div style={{display:"flex",gap:10,marginTop:18}}>
            <button onClick={editSupplier?updateSupplier:saveSupplier} style={{flex:1,background:"#92400E",color:"#fff",border:"none",borderRadius:8,padding:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",fontSize:13}}>{editSupplier?"Save Changes":"Add Supplier"}</button>
            <button onClick={()=>{setShowAddSupplier(false);setEditSupplier(null);}} style={{flex:1,background:"#F1F5F9",color:"#64748B",border:"none",borderRadius:8,padding:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",fontSize:13}}>Cancel</button>
          </div>
        </Modal>
      )}

      {msgLead&&(
        <Modal title="AI Outreach Message" onClose={()=>{setMsgLead(null);setMsgText("");setMsgCopied(false);}}>
          <div style={{fontSize:12,color:"#94A3B8",marginBottom:14}}>
            To: <strong style={{color:"#475569"}}>{msgLead.name}</strong> · {msgLead.area} · <TypePill type={msgLead.type}/>
          </div>
          {msgLoading?<Spinner label="Writing personalized message…"/>:<textarea value={msgText} onChange={e=>setMsgText(e.target.value)} rows={7} style={{...inputStyle,lineHeight:1.8,resize:"vertical"}}/>}
          <div style={{display:"flex",gap:10,marginTop:14}}>
            <button onClick={()=>{navigator.clipboard.writeText(msgText);setMsgCopied(true);setTimeout(()=>setMsgCopied(false),2500);}} disabled={msgLoading} style={{flex:1,background:msgCopied?"#166534":"#92400E",color:"#fff",border:"none",borderRadius:8,padding:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit",fontSize:13,transition:"background .2s"}}>
              {msgCopied?"✅ Copied!":"📋 Copy Message"}
            </button>
            <button onClick={()=>{setMsgLead(null);setMsgText("");setMsgCopied(false);}} style={{flex:1,background:"#F1F5F9",color:"#64748B",border:"none",borderRadius:8,padding:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit",fontSize:13}}>Close</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
