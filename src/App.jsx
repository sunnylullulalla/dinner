import { useState, useEffect, useMemo, useRef } from "react";
import storage from "./storage.js";

/* ───────── 저장 ─────────
   menus: 메뉴판 [{id, name, memo, createdAt}]
   plans: 식단표 {날짜(YYYY-MM-DD): [요리이름, ...]} */
const KEY = "dinner-log-v2";

async function loadData() {
  try {
    const r = await storage.get(KEY);
    if (r) {
      const d = JSON.parse(r.value);
      const plans = {};
      Object.entries(d.plans || {}).forEach(([day, v]) => { plans[day] = Array.isArray(v) ? v : v ? [v] : []; });
      return { menus: d.menus || [], plans };
    }
  } catch { /* 없음 */ }
  return { menus: [], plans: {} };
}
async function saveData(d) {
  try { await storage.set(KEY, JSON.stringify(d)); } catch (e) { console.error(e); }
}

/* ───────── 날짜 ───────── */
const fmt = d => d.toISOString().slice(0, 10);
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return fmt(d); };
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const prettyDate = s => { const d = new Date(s + "T00:00:00"); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`; };
/* 일요일 시작 7일 */
function weekDates(weekOffset) {
  const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  const sunday = new Date(d);
  sunday.setDate(d.getDate() - d.getDay() + weekOffset * 7);
  return Array.from({ length: 7 }, (_, i) => { const x = new Date(sunday); x.setDate(sunday.getDate() + i); return fmt(x); });
}
const linkify = text => ((text || "").match(/https?:\/\/[^\s]+/g) || []);
const agoLabel = s => {
  if (!s) return "";
  const diff = Math.round((new Date(today() + "T00:00:00") - new Date(s + "T00:00:00")) / 86400000);
  if (diff <= 0) return "오늘";
  if (diff === 1) return "어제";
  if (diff < 7) return `${diff}일 전`;
  if (diff < 14) return "지난주";
  if (diff < 30) return `${Math.floor(diff / 7)}주 전`;
  return `${Math.floor(diff / 30)}달 전`;
};

export default function App() {
  const [data, setData] = useState(null);
  const [name, setName] = useState("");
  const [memo, setMemo] = useState("");
  const [toast, setToast] = useState("");
  const [weekOffset, setWeekOffset] = useState(0);
  const [editing, setEditing] = useState(null);       // 'new' | id | null
  const [editName, setEditName] = useState("");
  const [editMemo, setEditMemo] = useState("");
  const [pickerDay, setPickerDay] = useState(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerUrl, setPickerUrl] = useState("");
  const [sort, setSort] = useState("recent"); // recent | freq | old
  /* 드래그 */
  const [drag, setDrag] = useState(null);             // {source:'menu'|'plan', name, fromDay, x, y}
  const [hover, setHover] = useState(null);           // {day, name|null}
  const dayRefs = useRef({});
  const dishRefs = useRef({});
  const dataRef = useRef(null);

  useEffect(() => { loadData().then(setData); }, []);
  useEffect(() => { dataRef.current = data; }, [data]);
  const persist = d => { setData(d); saveData(d); };
  const flash = m => { setToast(m); setTimeout(() => setToast(""), 1800); };

  const week = useMemo(() => weekDates(weekOffset), [weekOffset]);
  const dayList = (d, plans = (data ? data.plans : {})) => plans[d] || [];
  const urlOf = nm => { const m = data && data.menus.find(x => x.name === nm); return m ? linkify(m.memo)[0] || (m.memo && m.memo.startsWith("http") ? m.memo.trim() : null) : null; };

  /* 메뉴별 사용 통계 (식단표에 담긴 날짜 기준) */
  const sortedMenus = useMemo(() => {
    if (!data) return [];
    const stat = {}; // name → {count, last}
    Object.entries(data.plans).forEach(([date, arr]) => {
      arr.forEach(n => {
        if (!stat[n]) stat[n] = { count: 0, last: "" };
        stat[n].count++;
        if (date > stat[n].last) stat[n].last = date;
      });
    });
    const withStat = data.menus.map(m => ({ ...m, count: stat[m.name]?.count || 0, last: stat[m.name]?.last || "" }));
    const recentKey = m => m.last || m.createdAt || "";
    if (sort === "freq") return withStat.sort((a, b) => b.count - a.count || (recentKey(b) > recentKey(a) ? 1 : -1));
    if (sort === "old") return withStat.sort((a, b) => (recentKey(a) > recentKey(b) ? 1 : -1)); // 오래 안 먹은 순
    return withStat.sort((a, b) => (recentKey(b) > recentKey(a) ? 1 : -1)); // 최근순
  }, [data, sort]);

  /* ── 메뉴 저장/수정/삭제 ── */
  const addMenu = () => {
    const n = name.trim();
    if (!n) return;
    if (data.menus.some(m => m.name === n)) { flash("이미 있는 이름이에요"); return; }
    persist({ ...data, menus: [{ id: Date.now(), name: n, memo: memo.trim(), createdAt: today() }, ...data.menus] });
    setName(""); setMemo("");
    flash("메뉴판에 저장했어요");
  };
  const openEdit = m => { setEditing(m.id); setEditName(m.name); setEditMemo(m.memo || ""); };
  const saveEdit = () => {
    const n = editName.trim();
    if (!n) return;
    const oldName = data.menus.find(m => m.id === editing)?.name;
    const plans = { ...data.plans };
    if (oldName && oldName !== n) Object.keys(plans).forEach(day => { plans[day] = plans[day].map(x => x === oldName ? n : x); });
    persist({ ...data, menus: data.menus.map(m => m.id === editing ? { ...m, name: n, memo: editMemo.trim() } : m), plans });
    setEditing(null); flash("저장했어요");
  };
  const deleteMenu = () => {
    const oldName = data.menus.find(m => m.id === editing)?.name;
    const plans = {};
    Object.entries(data.plans).forEach(([day, arr]) => { plans[day] = arr.filter(x => x !== oldName); });
    persist({ ...data, menus: data.menus.filter(m => m.id !== editing), plans });
    setEditing(null); flash("삭제했어요");
  };

  /* ── 식단표 담기/빼기 ── */
  const addToDay = (day, menuName, cur = data) => {
    const list = dayList(day, cur.plans);
    if (list.includes(menuName)) { flash("이미 그날에 있어요"); return cur; }
    const next = { ...cur, plans: { ...cur.plans, [day]: [...list, menuName] } };
    persist(next); return next;
  };
  const removeFromDay = (day, menuName) =>
    persist({ ...data, plans: { ...data.plans, [day]: dayList(day).filter(x => x !== menuName) } });

  /* 요일 +추가 시트: 새 메뉴 입력 → 메뉴판 저장 + 담기 + 닫기 */
  const addNewMenuToDay = () => {
    const n = pickerQuery.trim();
    if (!n || !pickerDay) return;
    let next = data;
    if (!data.menus.some(m => m.name === n)) next = { ...data, menus: [{ id: Date.now(), name: n, memo: pickerUrl.trim(), createdAt: today() }, ...data.menus] };
    addToDay(pickerDay, n, next);
    setPickerQuery(""); setPickerUrl(""); setPickerDay(null);
    flash("메뉴판에 저장하고 담았어요");
  };

  /* ── 드래그앤드롭 ── */
  const findTarget = (ev, payload) => {
    if (payload.source === "plan") {
      for (const [key, el] of Object.entries(dishRefs.current)) {
        if (!el) continue;
        const [day, nm] = key.split("|");
        if (day === payload.fromDay && nm === payload.name) continue;
        const r = el.getBoundingClientRect();
        if (ev.clientY >= r.top && ev.clientY <= r.bottom && ev.clientX >= r.left && ev.clientX <= r.right) return { day, name: nm };
      }
    }
    for (const [day, el] of Object.entries(dayRefs.current)) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (ev.clientY >= r.top && ev.clientY <= r.bottom && ev.clientX >= r.left && ev.clientX <= r.right) return { day, name: null };
    }
    return null;
  };

  const startDrag = (e, payload) => {
    e.preventDefault();
    setDrag({ ...payload, x: e.clientX, y: e.clientY });
    const move = ev => { setDrag(dr => dr && { ...dr, x: ev.clientX, y: ev.clientY }); setHover(findTarget(ev, payload)); };
    const up = ev => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const target = findTarget(ev, payload);
      const cur = dataRef.current;
      if (target && cur) {
        if (payload.source === "menu") {
          if (target.day) addToDay(target.day, payload.name, cur);
        } else {
          const plans = { ...cur.plans };
          const { name: dish, fromDay } = payload;
          if (target.name) {
            const fromArr = [...(plans[fromDay] || [])];
            const iA = fromArr.indexOf(dish);
            if (target.day === fromDay) {
              const iB = fromArr.indexOf(target.name);
              [fromArr[iA], fromArr[iB]] = [fromArr[iB], fromArr[iA]];
              plans[fromDay] = fromArr;
            } else {
              const toArr = [...(plans[target.day] || [])];
              const iB = toArr.indexOf(target.name);
              if (toArr.includes(dish) || fromArr.includes(target.name)) { flash("같은 요리가 이미 그날에 있어요"); setDrag(null); setHover(null); return; }
              fromArr[iA] = target.name; toArr[iB] = dish;
              plans[fromDay] = fromArr; plans[target.day] = toArr;
            }
            setData({ ...cur, plans }); saveData({ ...cur, plans });
          } else if (target.day !== fromDay) {
            const from = (plans[fromDay] || []).filter(x => x !== dish);
            const to = plans[target.day] || [];
            if (to.includes(dish)) flash("이미 그날에 있어요");
            else { plans[fromDay] = from; plans[target.day] = [...to, dish]; setData({ ...cur, plans }); saveData({ ...cur, plans }); }
          }
        }
      }
      setDrag(null); setHover(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  if (!data) return <div style={{ ...S.page, display: "flex", alignItems: "center", justifyContent: "center", color: "#8A8578" }}>불러오는 중…</div>;

  const weekLabel = (() => {
    const a = new Date(week[0] + "T00:00:00"), b = new Date(week[6] + "T00:00:00");
    return `${a.getMonth() + 1}/${a.getDate()} ~ ${b.getMonth() + 1}/${b.getDate()}`;
  })();
  const pickerMatches = data.menus.filter(m => m.name.includes(pickerQuery.trim()));

  return (
    <div style={S.page}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;900&display=swap');
        *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
        button:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid #3E6B4A;outline-offset:2px}
        input::placeholder,textarea::placeholder{color:#B5AFA0}
        button:disabled{opacity:.35;cursor:default}
        .col::-webkit-scrollbar{width:0}
      `}</style>

      <header style={S.header}>
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2, color: "#8A8578" }}>우리집 저녁 가계부</div>
        <div style={{ ...S.row, marginTop: 4 }}>
          <button style={S.arrowBtn} onClick={() => setWeekOffset(w => w - 1)} aria-label="이전 주">◀</button>
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 16, fontWeight: 900 }}>{weekLabel}</div>
            <div style={{ fontSize: 10, color: "#B5AFA0" }}>{weekOffset === 0 ? "이번 주" : weekOffset === 1 ? "다음 주" : weekOffset === -1 ? "지난 주" : `${Math.abs(weekOffset)}주 ${weekOffset > 0 ? "후" : "전"}`}</div>
          </div>
          <button style={S.arrowBtn} onClick={() => setWeekOffset(w => w + 1)} aria-label="다음 주">▶</button>
        </div>
      </header>

      <div style={S.split}>
        {/* ── 좌: 식단표 ── */}
        <div className="col" style={S.leftCol}>
          <div style={S.colTitle}>식단표</div>
          {week.map(d => {
            const dishes = dayList(d);
            const isToday = d === today();
            const dayHover = drag && hover && hover.day === d && !hover.name;
            return (
              <div key={d} ref={el => { dayRefs.current[d] = el; }}
                style={{ ...S.dayCard, borderColor: dayHover ? "#3E6B4A" : "#EDEAE1", background: dayHover ? "#EAF1EC" : "#fff", borderLeft: isToday ? "3px solid #3E6B4A" : "1px solid " + (dayHover ? "#3E6B4A" : "#EDEAE1") }}>
                <div style={S.row}>
                  <span style={{ fontSize: 13, fontWeight: 900, color: isToday ? "#3E6B4A" : "#26241F" }}>
                    {DOW[new Date(d + "T00:00:00").getDay()]} <span style={{ fontSize: 10, fontWeight: 500, color: "#B5AFA0" }}>{d.slice(5).replace("-", "/")}</span>
                  </span>
                  <button style={S.plusBtn} onClick={() => { setPickerDay(d); setPickerQuery(""); setPickerUrl(""); }} aria-label="메뉴 추가">+</button>
                </div>
                {dishes.length === 0 ? (
                  <div style={{ fontSize: 11, color: dayHover ? "#3E6B4A" : "#C6C0B0", marginTop: 6, fontWeight: dayHover ? 700 : 400 }}>{dayHover ? "여기에 놓기" : "비어 있음"}</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
                    {dishes.map(n => {
                      const swap = drag && hover && hover.day === d && hover.name === n;
                      return (
                        <div key={n} ref={el => { dishRefs.current[`${d}|${n}`] = el; }}
                          style={{ ...S.dishRow, opacity: drag && drag.source === "plan" && drag.name === n && drag.fromDay === d ? .35 : 1, background: swap ? "#EAF1EC" : "#FAF9F5", borderColor: swap ? "#3E6B4A" : "#EDEAE1" }}>
                          <span onPointerDown={e => startDrag(e, { source: "plan", name: n, fromDay: d })} style={S.handle} aria-label={`${n} 이동`}>⠿</span>
                          <span style={{ flex: 1, fontSize: 12, fontWeight: 700, minWidth: 0, wordBreak: "break-all" }}>{n}</span>
                          {urlOf(n) && <a href={urlOf(n)} target="_blank" rel="noopener noreferrer" style={S.recipeBtn} aria-label={`${n} 레시피 열기`} onPointerDown={e => e.stopPropagation()}>레시피↗</a>}
                          <button onClick={() => removeFromDay(d, n)} aria-label={`${n} 빼기`} style={S.chipX}>×</button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── 우: 메뉴판 ── */}
        <div className="col" style={S.rightCol}>
          <div style={S.colTitle}>메뉴판</div>
          <div style={S.addForm}>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="메뉴 이름" style={{ ...S.miniInput, width: "100%" }} />
            <input value={memo} onChange={e => setMemo(e.target.value)} placeholder="레시피 링크 (선택)" inputMode="url" style={{ ...S.miniInput, width: "100%", marginTop: 6 }} />
            <button onClick={addMenu} style={{ ...S.primaryBtn, width: "100%", padding: "9px 0", marginTop: 6, fontSize: 13 }}>추가</button>
          </div>
          {data.menus.length === 0 ? (
            <div style={{ ...S.empty, fontSize: 12, padding: "18px 10px" }}>위에 입력해<br />메뉴를 추가하세요</div>
          ) : (
            <>
              <div style={S.sortRow}>
                {[["recent", "최근순"], ["freq", "자주순"], ["old", "오래된순"]].map(([id, label]) => (
                  <button key={id} onClick={() => setSort(id)} style={{ ...S.sortBtn, background: sort === id ? "#3E6B4A" : "transparent", color: sort === id ? "#fff" : "#8A8578" }}>{label}</button>
                ))}
              </div>
              {sortedMenus.map(m => (
                <div key={m.id} style={{ ...S.menuCard, opacity: drag && drag.source === "menu" && drag.name === m.name ? .35 : 1 }}>
                  <span onPointerDown={e => startDrag(e, { source: "menu", name: m.name })} style={S.handle} aria-label={`${m.name} 식단표로 끌기`}>⠿</span>
                  <div style={{ flex: 1, minWidth: 0 }} onClick={() => openEdit(m)}>
                    <div style={{ fontSize: 13, fontWeight: 700, wordBreak: "break-all" }}>{m.name}{urlOf(m.name) && <span style={S.linkMark}>↗</span>}</div>
                    <div style={{ fontSize: 10, color: "#B5AFA0", marginTop: 1 }}>
                      {m.count > 0 ? `${m.count}번${m.last ? " · " + agoLabel(m.last) : ""}` : "아직 안 씀"}
                    </div>
                  </div>
                </div>
              ))}
              <div style={{ fontSize: 10, color: "#B5AFA0", marginTop: 6, lineHeight: 1.5 }}>⠿ 를 왼쪽 요일로 끌어 배치 · 이름을 누르면 링크 수정</div>
            </>
          )}
        </div>
      </div>

      {/* 드래그 고스트 */}
      {drag && <div style={{ ...S.ghost, left: drag.x, top: drag.y }}>{drag.name}</div>}

      {/* 요일 +추가 시트 */}
      {pickerDay && (
        <div style={S.overlay} onClick={() => setPickerDay(null)}>
          <div style={S.sheet} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 900, marginBottom: 4 }}>{prettyDate(pickerDay)} 저녁</div>
            <div style={{ fontSize: 12, color: "#8A8578", marginBottom: 10 }}>메뉴판에서 고르거나, 새 메뉴를 입력하고 확인을 누르세요</div>
            <input
              value={pickerQuery}
              onChange={e => setPickerQuery(e.target.value)}
              onKeyDown={e => { if (e.key !== "Enter") return; if (e.nativeEvent.isComposing || e.keyCode === 229) return; e.preventDefault(); addNewMenuToDay(); }}
              onKeyUp={e => { if (e.key === "Enter") addNewMenuToDay(); }}
              enterKeyHint="done"
              placeholder="메뉴 검색 · 새 메뉴는 입력 후 확인"
              style={{ ...S.textInput, width: "100%", marginBottom: 8 }}
            />
            <input
              value={pickerUrl}
              onChange={e => setPickerUrl(e.target.value)}
              inputMode="url"
              placeholder="레시피 링크 (선택) — 새 메뉴에 함께 저장"
              style={{ ...S.textInput, width: "100%", marginBottom: 10 }}
            />
            <div style={{ maxHeight: "40vh", overflowY: "auto" }}>
              {pickerMatches.map(m => {
                const added = dayList(pickerDay).includes(m.name);
                return (
                  <button key={m.id} onClick={() => added ? removeFromDay(pickerDay, m.name) : addToDay(pickerDay, m.name)}
                    style={{ ...S.pickRow, background: added ? "#EAF1EC" : "#FAF9F5", borderColor: added ? "#3E6B4A" : "#EDEAE1" }}>
                    <span style={{ fontWeight: 700 }}>{m.name}</span>
                    <span style={{ fontSize: 12, color: added ? "#3E6B4A" : "#B5AFA0", fontWeight: 700 }}>{added ? "담김 ✓" : "담기"}</span>
                  </button>
                );
              })}
              {pickerMatches.length === 0 && !pickerQuery.trim() && <div style={{ textAlign: "center", color: "#B5AFA0", fontSize: 13, padding: 20 }}>메뉴판이 비어 있어요 — 위에 새 메뉴를 입력해보세요</div>}
            </div>
            <button style={{ ...S.primaryBtn, width: "100%", padding: "13px 0", marginTop: 12 }} onClick={() => setPickerDay(null)}>완료</button>
          </div>
        </div>
      )}

      {/* 메뉴 추가/수정 시트 */}
      {editing !== null && (
        <div style={S.overlay} onClick={() => setEditing(null)}>
          <div style={S.sheet} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 900, marginBottom: 10 }}>메뉴 수정</div>
            <input value={editName} onChange={e => setEditName(e.target.value)} placeholder="메뉴명 (예: 애호박당근덮밥)" style={{ ...S.textInput, width: "100%" }} />
            <input value={editMemo} onChange={e => setEditMemo(e.target.value)} placeholder="레시피 링크 (선택)" inputMode="url" style={{ ...S.textInput, width: "100%", marginTop: 8 }} />
            {linkify(editMemo).length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {linkify(editMemo).map((url, i) => <a key={i} href={url} target="_blank" rel="noopener noreferrer" style={S.linkChip}>레시피 열기 ↗</a>)}
              </div>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button style={{ ...S.smallBtn, padding: "12px 16px", fontSize: 14, color: "#BE4B3B" }} onClick={deleteMenu}>삭제</button>
              <button style={{ ...S.smallBtn, flex: 1, padding: "12px 0", fontSize: 14 }} onClick={() => setEditing(null)}>닫기</button>
              <button style={{ ...S.primaryBtn, flex: 2, padding: "12px 0" }} onClick={saveEdit}>저장</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div style={S.toast}>{toast}</div>}
    </div>
  );
}

/* ───────── 스타일 ───────── */
const S = {
  page: { minHeight: "100vh", background: "#F4F2EC", fontFamily: "'Noto Sans KR',sans-serif", maxWidth: 480, margin: "0 auto", position: "relative", color: "#26241F" },
  header: { padding: "16px 14px 10px", position: "sticky", top: 0, background: "#F4F2EC", zIndex: 5 },
  row: { display: "flex", justifyContent: "space-between", alignItems: "center" },
  split: { display: "flex", gap: 8, padding: "0 10px 24px", alignItems: "flex-start" },
  leftCol: { flex: 1.35, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 },
  rightCol: { flex: 1, minWidth: 0, position: "sticky", top: 78, alignSelf: "flex-start", maxHeight: "calc(100vh - 90px)", overflowY: "auto" },
  colTitle: { fontSize: 12, fontWeight: 900, color: "#8A8578", letterSpacing: 1 },
  dayCard: { background: "#fff", borderRadius: 12, padding: "9px 10px", border: "1px solid #EDEAE1", transition: "background .15s, border-color .15s" },
  menuCard: { display: "flex", alignItems: "center", gap: 6, background: "#fff", border: "1px solid #EDEAE1", borderRadius: 10, padding: "5px 8px", marginBottom: 4 },
  addForm: { background: "#fff", border: "1px solid #EDEAE1", borderRadius: 12, padding: 8, margin: "6px 0 10px" },
  sortRow: { display: "flex", gap: 3, background: "#EDEAE1", borderRadius: 9, padding: 3, marginBottom: 8 },
  sortBtn: { flex: 1, border: "none", borderRadius: 7, padding: "6px 0", fontSize: 11, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", transition: "background .15s, color .15s" },
  miniInput: { border: "1.5px solid #DDD8CC", borderRadius: 9, padding: "8px 9px", fontSize: 13, fontFamily: "inherit", color: "#26241F" },
  dishRow: { display: "flex", alignItems: "center", gap: 5, background: "#FAF9F5", border: "1px solid #EDEAE1", borderRadius: 9, padding: "6px 6px", transition: "background .15s, border-color .15s" },
  handle: { touchAction: "none", cursor: "grab", color: "#B5AFA0", fontSize: 15, padding: "2px 4px", userSelect: "none", flexShrink: 0 },
  chipX: { background: "none", border: "none", color: "#C6C0B0", fontSize: 15, cursor: "pointer", padding: "0 4px", fontFamily: "inherit", lineHeight: 1, flexShrink: 0 },
  recipeBtn: { fontSize: 10, fontWeight: 700, color: "#3E6B4A", background: "#EAF1EC", borderRadius: 6, padding: "3px 5px", textDecoration: "none", flexShrink: 0, whiteSpace: "nowrap" },
  linkMark: { color: "#3E6B4A", fontWeight: 900, marginLeft: 4, fontSize: 11 },
  plusBtn: { background: "#F0EDE4", color: "#3E6B4A", border: "none", borderRadius: 8, width: 28, height: 28, fontSize: 18, fontWeight: 900, cursor: "pointer", fontFamily: "inherit", lineHeight: 1, flexShrink: 0 },
  arrowBtn: { background: "none", border: "none", fontSize: 16, color: "#8A8578", cursor: "pointer", padding: "6px 12px", fontFamily: "inherit" },
  empty: { background: "#fff", borderRadius: 12, border: "1px solid #EDEAE1", textAlign: "center", color: "#B5AFA0", lineHeight: 1.6 },
  textInput: { border: "1.5px solid #DDD8CC", borderRadius: 12, padding: "11px 12px", fontSize: 15, fontFamily: "inherit", color: "#26241F" },
  textarea: { width: "100%", border: "1.5px solid #DDD8CC", borderRadius: 12, padding: "11px 12px", fontSize: 14, fontFamily: "inherit", color: "#26241F", marginTop: 8, resize: "vertical", lineHeight: 1.6 },
  primaryBtn: { background: "#3E6B4A", color: "#fff", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 900, fontFamily: "inherit", cursor: "pointer" },
  smallBtn: { background: "#F0EDE4", color: "#26241F", border: "none", borderRadius: 999, padding: "7px 13px", fontSize: 12, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", flexShrink: 0 },
  linkChip: { fontSize: 12, fontWeight: 700, color: "#3E6B4A", background: "#EAF1EC", borderRadius: 999, padding: "6px 12px", textDecoration: "none" },
  pickRow: { width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", border: "1.5px solid #EDEAE1", borderRadius: 12, padding: "12px 14px", marginBottom: 8, fontFamily: "inherit", fontSize: 14, cursor: "pointer", textAlign: "left", color: "#26241F" },
  ghost: { position: "fixed", transform: "translate(-50%,-120%)", background: "#26241F", color: "#fff", borderRadius: 999, padding: "7px 14px", fontSize: 12, fontWeight: 700, zIndex: 40, pointerEvents: "none", boxShadow: "0 6px 16px rgba(0,0,0,.25)", whiteSpace: "nowrap" },
  overlay: { position: "fixed", inset: 0, background: "rgba(38,36,31,.45)", zIndex: 20, display: "flex", alignItems: "flex-end", justifyContent: "center" },
  sheet: { background: "#fff", borderRadius: "20px 20px 0 0", padding: "20px 16px calc(20px + env(safe-area-inset-bottom))", width: "100%", maxWidth: 480 },
  toast: { position: "fixed", bottom: 30, left: "50%", transform: "translateX(-50%)", background: "#26241F", color: "#fff", borderRadius: 999, padding: "9px 18px", fontSize: 13, fontWeight: 700, zIndex: 30 },
};
