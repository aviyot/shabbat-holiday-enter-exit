"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import styles from "./page.module.css";
import { toEventSlug, findBySlug } from "@/lib/eventSlug";
import israeliCities from "@/lib/israeliCities.json";
import type { IsraeliCity, IsraeliCityTimes, ShabatRecord } from "@/lib/types";
import {
  extractIsoDate,
  findUpcomingEventIndex,
  formatDisplayDate,
  getDayName,
  isDatasetExhausted,
  isShabatRecord,
} from "@/lib/shabatDate";
import { formatHM } from "@/lib/hm";
import { toHebWeek } from "@/lib/hebWeek";
import { APP_UPDATING_EVENT, UPDATE_CITIES_KEY } from "./ServiceWorkerRegistration";

const LS_KEY = "shabatHolidyTime";
const LS_KEY_DATE = "shabatHolidyTime_lastUpdate";
const RECENT_CITIES_KEY = "shabatRecentCities";
const REMEMBERED_CITY_KEY = "shabatRememberedCity";
const MAX_CITY_CACHE_ENTRIES = 200;
const BUILT_IN_CITY_IDS = new Set([281184, 293397, 295530, 294801]);
const cityById = new Map<number, IsraeliCity>(
  israeliCities.map((city) => [city.geonameId, city]),
);
const selectableCities = [...israeliCities]
  .sort((a, b) => a.displayName.localeCompare(b.displayName, "he"));

function normalizeCitySearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u0591-\u05c7]/g, "")
    .toLocaleLowerCase("he");
}

function isIsraeliCityTimes(value: unknown): value is IsraeliCityTimes {
  return (
    typeof value === "object" &&
    value !== null &&
    "enter" in value &&
    typeof value.enter === "string" &&
    "exit" in value &&
    typeof value.exit === "string"
  );
}

function buildEventUrl(record: ShabatRecord): string {
  const params = new URLSearchParams({ event: toEventSlug(record) });
  return `/?${params.toString()}`;
}

function cacheCityTimes(
  cache: Map<string, IsraeliCityTimes>,
  key: string,
  times: IsraeliCityTimes,
) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CITY_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, times);
}

type CityTimesResult =
  | { date: string; times: IsraeliCityTimes }
  | { date: string; error: true };

interface Props {
  records: ShabatRecord[];
}

export default function EventViewer({ records: serverRecords }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [records, setRecords] = useState<ShabatRecord[]>(serverRecords);
  const [futureEventIndex, setFutureEventIndex] = useState(0);
  const [eventIndex, setEventIndex] = useState(0);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [fromLocal, setFromLocal] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [storageNotice, setStorageNotice] = useState("");
  const [cityStorageError, setCityStorageError] = useState("");
  const [citySearch, setCitySearch] = useState("");
  const [activeResultIndex, setActiveResultIndex] = useState(-1);
  const [selectedCityIds, setSelectedCityIds] = useState<number[]>([]);
  const [rememberCityError, setRememberCityError] = useState("");
  const [recentCityIds, setRecentCityIds] = useState<number[]>([]);
  const [cityTimesById, setCityTimesById] = useState<Record<number, CityTimesResult>>({});
  const [cityRetry, setCityRetry] = useState(0);
  const cityTimesCache = useRef<Map<string, IsraeliCityTimes>>(new Map());
  const initializedRef = useRef(false);
  const [shareMessage, setShareMessage] = useState("");
  const [manualShareText, setManualShareText] = useState("");

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    let updateCityIds: number[] | undefined;
    try {
      const savedForUpdate = sessionStorage.getItem(UPDATE_CITIES_KEY);
      if (savedForUpdate !== null) {
        sessionStorage.removeItem(UPDATE_CITIES_KEY);
        const parsed: unknown = JSON.parse(savedForUpdate);
        if (
          !Array.isArray(parsed) ||
          !parsed.every(
            (id): id is number =>
              typeof id === "number" && Number.isInteger(id) && cityById.has(id),
          )
        ) {
          throw new Error("Invalid cities saved for an application update");
        }
        updateCityIds = [...new Set(parsed)];
      }
    } catch (error) {
      console.error("Failed to restore cities after application update", error);
      setRememberCityError("לא ניתן לשחזר את היישובים לאחר עדכון האפליקציה.");
    }

    try {
      const storedCity = localStorage.getItem(REMEMBERED_CITY_KEY);
      if (storedCity !== null) {
        const parsed: unknown = JSON.parse(storedCity);
        const ids: unknown = Array.isArray(parsed)
          ? parsed
          : parsed === null ? [] : [parsed];
        if (
          !Array.isArray(ids) ||
          !ids.every(
            (id): id is number =>
              typeof id === "number" && Number.isInteger(id) && cityById.has(id),
          )
        ) {
          throw new Error("Invalid remembered cities");
        }
        setSelectedCityIds([...new Set(ids)]);
      }
    } catch (error) {
      console.error("Failed to load remembered cities", error);
      setRememberCityError("לא ניתן לטעון את היישובים השמורים במכשיר.");
    }
    if (updateCityIds) {
      setSelectedCityIds(updateCityIds);
      saveRememberedCities(updateCityIds);
    }

    try {
      const storedCities = localStorage.getItem(RECENT_CITIES_KEY);
      if (storedCities) {
        const parsed: unknown = JSON.parse(storedCities);
        if (
          !Array.isArray(parsed) ||
          !parsed.every(
            (id): id is number => typeof id === "number" && Number.isInteger(id),
          )
        ) {
          throw new Error("Invalid recent city list");
        }
        setRecentCityIds(
          [
            ...new Set(
              parsed.filter((id) => cityById.has(id)),
            ),
          ].slice(0, 5),
        );
      }
    } catch (error) {
      console.error("Failed to load recent cities", error);
      setCityStorageError("לא ניתן לטעון את רשימת הערים האחרונות מהמכשיר.");
    }

    if (serverRecords.length > 0) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(serverRecords));
        localStorage.setItem(LS_KEY_DATE, new Date().toISOString());
      } catch (error) {
        console.error("Failed to save Shabbat data locally", error);
        setStorageNotice("המידע מוצג, אך לא ניתן לשמור עותק במכשיר לשימוש ללא רשת.");
      }

      const fi = findUpcomingEventIndex(serverRecords);
      const event = searchParams.get("event");
      const slugIndex = event ? findBySlug(serverRecords, event) : -1;
      const initial = slugIndex >= 0 ? slugIndex : fi;

      setFutureEventIndex(fi);
      setEventIndex(initial);
    } else {
      try {
        const stored = localStorage.getItem(LS_KEY);
        if (!stored) throw new Error("No locally saved Shabbat data");
        const parsed: unknown = JSON.parse(stored);
        if (
          !Array.isArray(parsed) ||
          parsed.length === 0 ||
          !parsed.every(isShabatRecord)
        ) {
          throw new Error("Invalid locally saved Shabbat data");
        }
        const fi = findUpcomingEventIndex(parsed);
        const event = searchParams.get("event");
        const slugIndex = event ? findBySlug(parsed, event) : -1;
        const initial = slugIndex >= 0 ? slugIndex : fi;
        setRecords(parsed);
        setFutureEventIndex(fi);
        setEventIndex(initial);
        router.replace(buildEventUrl(parsed[initial]), { scroll: false });
        setFromLocal(true);
      } catch (error) {
        console.error("Failed to load locally saved Shabbat data", error);
        setLoadError("לא ניתן לטעון את זמני השבת והחג. בדקו את החיבור לאינטרנט ונסו שוב.");
      }
    }
    setDataLoaded(true);
  }, [router, searchParams, serverRecords]);

  useEffect(() => {
    if (!dataLoaded || records.length === 0) return;
    const eventParam = searchParams.get("event");
    if (!eventParam) return;
    const slugIndex = findBySlug(records, eventParam);
    if (slugIndex >= 0 && slugIndex !== eventIndex) {
      setEventIndex(slugIndex);
    }
  }, [dataLoaded, records, searchParams, eventIndex]);

  useEffect(() => {
    function saveCitiesForUpdate() {
      try {
        sessionStorage.setItem(UPDATE_CITIES_KEY, JSON.stringify(selectedCityIds));
      } catch (error) {
        console.error("Failed to preserve cities before application update", error);
      }
    }

    window.addEventListener(APP_UPDATING_EVENT, saveCitiesForUpdate);
    return () => window.removeEventListener(APP_UPDATING_EVENT, saveCitiesForUpdate);
  }, [selectedCityIds]);

  const eventPosition = eventIndex - futureEventIndex;
  const currentEvent = records[eventIndex];
  const isHebcalFallback = currentEvent?.source === "hebcal";
  const eventDate = currentEvent ? extractIsoDate(currentEvent.date) : "";
  const datasetExhausted = dataLoaded && isDatasetExhausted(records);
  const selectedCities = selectedCityIds
    .map((id) => cityById.get(id))
    .filter((city): city is IsraeliCity => city !== undefined);
  const normalizedCitySearch = normalizeCitySearch(citySearch.trim());
  const cityResults = normalizedCitySearch
    ? selectableCities
        .filter((city) =>
          normalizeCitySearch(city.displayName).includes(normalizedCitySearch) ||
            city.searchNames.some((name) =>
              normalizeCitySearch(name).includes(normalizedCitySearch),
            ),
        )
        .slice(0, 8)
    : [];
  const recentCities = recentCityIds
    .map((id) => cityById.get(id))
    .filter((city): city is IsraeliCity => city !== undefined);
  const hasCityErrors = selectedCityIds.some((id) => {
    const result = cityTimesById[id];
    return result?.date === eventDate && "error" in result;
  });

  useEffect(() => {
    if (!eventDate) {
      setCityTimesById({});
      return;
    }

    const date = eventDate;
    const controller = new AbortController();
    const cache = cityTimesCache.current;
    const cachedResults: Record<number, CityTimesResult> = {};
    const pending: number[] = [];
    for (const id of selectedCityIds) {
      const times = cache.get(`${date}:${id}`);
      if (times) {
        cachedResults[id] = { date, times };
      } else {
        pending.push(id);
      }
    }
    setCityTimesById(cachedResults);

    let nextIndex = 0;
    async function loadCityTimes() {
      while (!controller.signal.aborted && nextIndex < pending.length) {
        const cityId = pending[nextIndex++];
        try {
          const params = new URLSearchParams({
            geonameid: String(cityId),
            date,
          });
          const response = await fetch(`/api/shabat/city?${params}`, {
            signal: controller.signal,
          });
          const result: unknown = await response.json();
          if (!response.ok) {
            const message =
              typeof result === "object" &&
              result !== null &&
              "error" in result &&
              typeof result.error === "string"
                ? result.error
                : "Failed to fetch selected city times";
            throw new Error(message);
          }
          if (!isIsraeliCityTimes(result)) {
            throw new Error("The city times response is invalid");
          }
          if (controller.signal.aborted) return;
          cacheCityTimes(cache, `${date}:${cityId}`, result);
          setCityTimesById((previous) => ({
            ...previous,
            [cityId]: { date, times: result },
          }));
        } catch (error) {
          if (controller.signal.aborted) return;
          console.error("Failed to load selected city times", cityId, error);
          setCityTimesById((previous) => ({
            ...previous,
            [cityId]: { date, error: true },
          }));
        }
      }
    }

    for (let i = 0; i < Math.min(4, pending.length); i++) {
      void loadCityTimes();
    }
    return () => controller.abort();
  }, [eventDate, selectedCityIds, cityRetry]);

  function saveRememberedCities(cityIds: number[]) {
    try {
      localStorage.setItem(REMEMBERED_CITY_KEY, JSON.stringify(cityIds));
      setRememberCityError("");
      return true;
    } catch (error) {
      console.error("Failed to save remembered cities", error);
      setRememberCityError("לא ניתן לשמור את היישובים במכשיר. הבחירה הקודמת עשויה להופיע לאחר רענון.");
      return false;
    }
  }

  function chooseCity(city: IsraeliCity) {
    setShareMessage("");
    setManualShareText("");
    if (!selectedCityIds.includes(city.geonameId)) {
      const updatedSelected = [...selectedCityIds, city.geonameId];
      setSelectedCityIds(updatedSelected);
      saveRememberedCities(updatedSelected);
    }
    setCitySearch("");
    setActiveResultIndex(-1);
    const updatedIds = [
      city.geonameId,
      ...recentCityIds.filter((id) => id !== city.geonameId),
    ].slice(0, 5);
    setRecentCityIds(updatedIds);
    try {
      localStorage.setItem(RECENT_CITIES_KEY, JSON.stringify(updatedIds));
      setCityStorageError("");
    } catch (error) {
      console.error("Failed to save recent cities", error);
      setCityStorageError("העיר נבחרה, אך לא ניתן לשמור את הבחירות האחרונות במכשיר.");
    }
  }

  function handleCitySearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (citySearch) {
        event.preventDefault();
        setCitySearch("");
        setActiveResultIndex(-1);
      }
      return;
    }
    if (cityResults.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveResultIndex((prev) => (prev + 1) % cityResults.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveResultIndex((prev) =>
        prev <= 0 ? cityResults.length - 1 : prev - 1,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = cityResults[activeResultIndex >= 0 ? activeResultIndex : 0];
      if (target) chooseCity(target);
    }
  }

  function removeSelectedCity(cityId: number) {
    const updatedSelected = selectedCityIds.filter((id) => id !== cityId);
    setSelectedCityIds(updatedSelected);
    saveRememberedCities(updatedSelected);
    setShareMessage("");
    setManualShareText("");
  }

  function clearRecentCities() {
    try {
      localStorage.removeItem(RECENT_CITIES_KEY);
      setRecentCityIds([]);
      setCityStorageError("");
    } catch (error) {
      console.error("Failed to clear recent cities", error);
      setCityStorageError("לא ניתן לנקות את רשימת הערים האחרונות מהמכשיר. נסו שוב.");
    }
  }

  function navigate(newIndex: number) {
    if (!dataLoaded || !records[newIndex]) return;
    setShareMessage("");
    setManualShareText("");
    setEventIndex(newIndex);
    router.replace(buildEventUrl(records[newIndex]), {
      scroll: false,
    });
  }

  function goNext() {
    navigate(Math.min(eventIndex + 1, records.length - 1));
  }
  function goBack() {
    navigate(Math.max(eventIndex - 1, 0));
  }
  function goNear() {
    navigate(futureEventIndex);
  }

  async function share() {
    if (!dataLoaded || !currentEvent) return;
    setShareMessage("");
    setManualShareText("");
    const eventName = currentEvent.type === "שבת"
      ? `שבת — פרשת ${currentEvent.parasha}`
      : currentEvent.parasha.startsWith(currentEvent.type)
        ? currentEvent.parasha
        : `${currentEvent.type} — ${currentEvent.parasha}`;
    const sourceLabel = isHebcalFallback
      ? "Hebcal (גיבוי — טרם פורסמו זמני המשרד לשירותי הדת)"
      : "המשרד לשירותי הדת";
    const message = `🕯️ זמני ${eventName}
${currentEvent.heb_date} · ${formatDisplayDate(currentEvent.date)}

זמני הערים הבאות: ${sourceLabel}

📍 ירושלים
כניסה: ${formatHM(currentEvent.Jerusalem_in)} · יציאה: ${formatHM(currentEvent.Jerusalem_out)}

📍 תל אביב
כניסה: ${formatHM(currentEvent.TelAviv_in)} · יציאה: ${formatHM(currentEvent.TelAviv_out)}

📍 באר שבע
כניסה: ${formatHM(currentEvent.BeerSheva_in)} · יציאה: ${formatHM(currentEvent.BeerSheva_out)}

📍 חיפה
כניסה: ${formatHM(currentEvent.Hayfa_in)} · יציאה: ${formatHM(currentEvent.Hayfa_out)}${
      selectedCities.map((city) => {
        const result = cityTimesById[city.geonameId];
        const times = result?.date === eventDate && "times" in result ? result.times : null;
        return `\n\n📍 ${city.displayName} (Hebcal)\nכניסה: ${
          times ? formatHM(times.enter) : "לא זמין כרגע"
        } · יציאה: ${times ? formatHM(times.exit) : "לא זמין כרגע"}`;
      }).join("")
    }`;

    const url = new URL(window.location.href);
    url.searchParams.set("event", toEventSlug(currentEvent));
    const shareData: ShareData = {
      title: "זמני כניסה ויציאת שבתות וחגים",
      text: message,
      url: url.href,
    };
    if (typeof navigator.share === "function") {
      try {
        await navigator.share(shareData);
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        console.error("Failed to share Shabbat times", error);
      }
    }

    const text = `${message}\n\n${url.href}`;
    if (typeof navigator.clipboard?.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        setShareMessage("הזמנים והקישור הועתקו ללוח.");
        return;
      } catch (error) {
        console.error("Failed to copy Shabbat times", error);
      }
    }
    setManualShareText(text);
    setShareMessage("השיתוף או ההעתקה האוטומטית אינם זמינים. ניתן להעתיק את הטקסט הבא ידנית.");
  }

  const isHoliday =
    currentEvent &&
    currentEvent.type !== "שבת" &&
    currentEvent.type !== "שבת חג";
  const activeOptionId =
    activeResultIndex >= 0 && cityResults[activeResultIndex]
      ? `city-option-${cityResults[activeResultIndex].geonameId}`
      : undefined;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>כניסת ויציאת שבת וחג</h1>
      </header>

      <nav className={styles.nav} aria-label="ניווט בין מועדים">
        <button
          type="button"
          onClick={goBack}
          disabled={!dataLoaded || !currentEvent || eventIndex <= 0}
        >
          <span>הקודם</span>
          {eventPosition < 0 && (
            <span
              className={styles.badge}
              dir="ltr"
              aria-label={`${Math.abs(eventPosition)} מועדים אחורה`}
            >
              {eventPosition}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={goNear}
          disabled={!dataLoaded || !currentEvent || eventIndex === futureEventIndex}
        >
          <span>מועד הקרוב</span>
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={!dataLoaded || !currentEvent || eventIndex >= records.length - 1}
        >
          <span>הבא</span>
          {eventPosition > 0 && (
            <span
              className={styles.badge}
              dir="ltr"
              aria-label={`${eventPosition} מועדים קדימה`}
            >
              +{eventPosition}
            </span>
          )}
        </button>
      </nav>

      <main className={styles.main}>
        {storageNotice && <p className={styles.notice} role="status">{storageNotice}</p>}
        {datasetExhausted && (
          <p className={styles.notice} role="status">
            מאגר משרד הדתות אינו כולל עדיין תאריכים עתידיים. מוצג המועד האחרון הזמין.
          </p>
        )}
        {loadError ? (
          <div className={styles.notice}>
            <p role="alert">{loadError}</p>
            <button type="button" onClick={() => window.location.reload()}>נסה שוב</button>
          </div>
        ) : dataLoaded && currentEvent ? (
          <section>
            <header
              className={
                eventIndex === futureEventIndex
                  ? styles.dataCaptionActive
                  : styles.dataCaption
              }
            >
              <div className={`${styles.dataCaptionItem} ${styles.dates}`}>
                <div>{currentEvent.heb_date}</div>
                <div>{formatDisplayDate(currentEvent.date)}</div>
              </div>
              <div className={styles.dataCaptionItem}>
                {currentEvent.type === "שבת" && (
                  <span>{currentEvent.type} פרשת </span>
                )}
                <span>{currentEvent.parasha} </span>
                {isHoliday && (
                  <span className={styles.holidayDay}>
                    ({toHebWeek(getDayName(currentEvent.date))})
                  </span>
                )}
              </div>
            </header>

            <div className={styles.data}>
              <table className={styles.timesTable}>
                <thead>
                  <tr><th scope="col">עיר</th><th scope="col">כניסה</th><th scope="col">יציאה</th></tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="rowgroup" colSpan={3} className={styles.cityGroupHeader}>
                      {isHebcalFallback ? (
                        <>ערים קבועות · <span dir="ltr">Hebcal</span> (גיבוי)</>
                      ) : (
                        "ערים קבועות · המשרד לשירותי הדת"
                      )}
                    </th>
                  </tr>
                  <tr><th scope="row">ירושלים</th><td>{formatHM(currentEvent.Jerusalem_in)}</td><td>{formatHM(currentEvent.Jerusalem_out)}</td></tr>
                  <tr><th scope="row">תל אביב</th><td>{formatHM(currentEvent.TelAviv_in)}</td><td>{formatHM(currentEvent.TelAviv_out)}</td></tr>
                  <tr><th scope="row">באר שבע</th><td>{formatHM(currentEvent.BeerSheva_in)}</td><td>{formatHM(currentEvent.BeerSheva_out)}</td></tr>
                  <tr><th scope="row">חיפה</th><td>{formatHM(currentEvent.Hayfa_in)}</td><td>{formatHM(currentEvent.Hayfa_out)}</td></tr>
                </tbody>
                {selectedCities.length > 0 && (
                  <tbody>
                    <tr>
                      <th scope="rowgroup" colSpan={3} className={styles.cityGroupHeader}>
                        יישובים נוספים · <span dir="ltr">Hebcal</span>
                      </th>
                    </tr>
                    {selectedCities.map((city) => {
                      const result = cityTimesById[city.geonameId];
                      const current = result?.date === eventDate ? result : undefined;
                      const times = current && "times" in current ? current.times : null;
                      const failed = current && "error" in current;
                      return (
                        <tr key={city.geonameId}>
                          <th scope="row">
                            {city.displayName} <small dir="ltr">(Hebcal)</small>{" "}
                            <button
                              type="button"
                              className={styles.removeCityButton}
                              aria-label={`הסר את ${city.displayName} מהטבלה`}
                              onClick={() => removeSelectedCity(city.geonameId)}
                            >
                              הסר
                            </button>
                            {failed && <div className={styles.cityError} role="alert">לא ניתן לטעון זמנים</div>}
                          </th>
                          <td>{times ? formatHM(times.enter) : failed ? "—" : "…"}</td>
                          <td>{times ? formatHM(times.exit) : failed ? "—" : "…"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                )}
              </table>
            </div>
            {hasCityErrors && (
              <div className={styles.notice} role="status">
                <p>לא ניתן לטעון חלק מזמני היישובים. בדקו את החיבור ונסו שוב.</p>
                <button type="button" className={styles.clearCityButton} onClick={() => setCityRetry((count) => count + 1)}>
                  נסה שוב
                </button>
              </div>
            )}
            <div className={styles.cityPicker}>
              <input
                id="city-search"
                className={styles.citySearchInput}
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={cityResults.length > 0}
                aria-controls="city-results-list"
                aria-activedescendant={activeOptionId}
                autoComplete="off"
                placeholder="חפש יישוב בישראל"
                aria-label="חפש יישוב בישראל"
                value={citySearch}
                onChange={(event) => {
                  setCitySearch(event.target.value);
                  setActiveResultIndex(-1);
                }}
                onKeyDown={handleCitySearchKeyDown}
              />
              {cityResults.length > 0 && (
                <ul
                  id="city-results-list"
                  role="listbox"
                  aria-label="תוצאות חיפוש יישובים"
                  className={styles.cityResults}
                >
                  {cityResults.map((city, index) => {
                    const isActive = index === activeResultIndex;
                    return (
                      <li key={city.geonameId} role="presentation">
                        <button
                          id={`city-option-${city.geonameId}`}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={`${styles.cityResultButton} ${isActive ? styles.cityResultButtonActive : ""}`}
                          onClick={() => chooseCity(city)}
                        >
                          {city.displayName}
                          {selectedCityIds.includes(city.geonameId) ? (
                            <span className={styles.cityAlreadyShown}>כבר נוסף</span>
                          ) : BUILT_IN_CITY_IDS.has(city.geonameId) && (
                            <span className={styles.cityAlreadyShown}>
                              {isHebcalFallback ? "קיימת בטבלה" : "קיימת בטבלה ממקור אחר"}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {normalizedCitySearch && cityResults.length === 0 && (
                <p className={styles.cityHelp}>לא נמצאו יישובים תואמים.</p>
              )}
              {recentCities.length > 0 && (
                <>
                  <div className={styles.recentCities}>
                    <span className={styles.cityPickerLabel}>נבחרו לאחרונה:</span>
                    {recentCities.map((city) => (
                      <button
                        type="button"
                        key={city.geonameId}
                        className={styles.recentCityButton}
                        onClick={() => chooseCity(city)}
                      >
                        {city.displayName}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={styles.clearRecentButton}
                    onClick={clearRecentCities}
                  >
                    נקה ערים אחרונות
                  </button>
                </>
              )}
              {cityStorageError && (
                <p className={styles.cityError} role="status">
                  {cityStorageError}
                </p>
              )}
              {rememberCityError && (
                <p className={styles.cityError} role="alert">
                  {rememberCityError}
                </p>
              )}
            </div>
          </section>
        ) : (
          <div className={styles.loading}>
            <span>טוען נתונים...</span>
          </div>
        )}
      </main>

      <div className={styles.shareArea}>
        <button type="button" className={styles.shareBtn} onClick={share} disabled={!dataLoaded || !currentEvent}>
          שתף
        </button>
        <p className={styles.shareMessage} role="status">{shareMessage}</p>
        {manualShareText && (
          <textarea
            className={styles.shareText}
            aria-label="טקסט לשיתוף בהעתקה ידנית"
            readOnly
            value={manualShareText}
            rows={10}
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
      </div>

      {dataLoaded && currentEvent && (
        <footer className={styles.footer}>
          {!datasetExhausted && isHebcalFallback ? (
            <p className={styles.notice} role="status">
              <span className={fromLocal ? styles.sourceLocal : styles.sourceFresh}>
                טרם פורסמו זמני{" "}
              </span>
              <a
                className={styles.hLink}
                href="https://data.gov.il/he/datasets/religion-office/my_dataset"
                target="_blank"
                rel="noopener noreferrer"
              >
                המשרד לשירותי הדת
              </a>
              <span className={fromLocal ? styles.sourceLocal : styles.sourceFresh}>
                {" "}לתאריך זה. זמני ארבע הערים הקבועות מחושבים כגיבוי באמצעות{" "}
              </span>
              <a
                className={styles.hLink}
                href="https://www.hebcal.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Hebcal
              </a>
              <span className={fromLocal ? styles.sourceLocal : styles.sourceFresh}>
                {" "}ועשויים להיות בהפרש של דקה–שתיים מהלוח הרשמי.
              </span>
              {fromLocal && <span> (עותק שמור במכשיר; לא ניתן לטעון מידע מהשרת)</span>}
            </p>
          ) : (
            <>
              <span className={fromLocal ? styles.sourceLocal : styles.sourceFresh}>
                זמני ארבע הערים הקבועות נלקחו מ{" "}
              </span>
              <a
                className={styles.hLink}
                href="https://data.gov.il/he/datasets/religion-office/my_dataset"
                target="_blank"
                rel="noopener noreferrer"
              >
                המשרד לשירותי הדת
              </a>
              {fromLocal && <span> (עותק שמור במכשיר; לא ניתן לטעון מידע מהשרת)</span>}
            </>
          )}
          <p className={styles.cityHelp}>
            ארבע הערים הקבועות הן ממשרד הדתות (ועם גיבוי אוטומטי מ־
            <a href="https://www.hebcal.com/" target="_blank" rel="noopener noreferrer">
              Hebcal
            </a>{" "}
            כאשר תאריכים רשמיים טרם פורסמו). היישובים שנבחרו מתווספים
            לשורות נפרדות, וזמניהם מחושבים על ידי{" "}
            <a href="https://www.hebcal.com/" target="_blank" rel="noopener noreferrer">
              Hebcal
            </a>
            . רשימת היישובים מבוססת על{" "}
            <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">
              GeoNames
            </a>
            .
          </p>
        </footer>
      )}
    </div>
  );
}
