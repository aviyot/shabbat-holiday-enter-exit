"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import styles from "./page.module.css";
import { toEventSlug, findBySlug } from "@/lib/eventSlug";
import israeliCities from "@/lib/israeliCities.json";
import type { IsraeliCity, IsraeliCityTimes, ShabatEnteExit } from "@/lib/types";
import { formatHM } from "@/lib/hm";
import { toHebWeek } from "@/lib/hebWeek";
import { APP_UPDATING_EVENT, UPDATE_CITIES_KEY } from "./ServiceWorkerRegistration";

const LS_KEY = "shabatHolidyTime";
const LS_KEY_DATE = "shabatHolidyTime_lastUpdate";
const RECENT_CITIES_KEY = "shabatRecentCities";
const REMEMBERED_CITY_KEY = "shabatRememberedCity";
const BUILT_IN_CITY_IDS = new Set([281184, 293397, 295530, 294801]);
const cityById = new Map<number, IsraeliCity>(
  israeliCities.map((city) => [city.geonameId, city]),
);
const selectableCities = israeliCities
  .sort((a, b) => a.displayName.localeCompare(b.displayName, "he"));

function isShabatRecord(value: unknown): value is ShabatEnteExit {
  if (typeof value !== "object" || value === null) return false;
  return (
    "heb_date" in value && typeof value.heb_date === "string" &&
    "date" in value && typeof value.date === "string" &&
    Number.isFinite(new Date(value.date).getTime()) &&
    "parasha" in value && typeof value.parasha === "string" &&
    "type" in value && typeof value.type === "string" &&
    "Jerusalem_in" in value && typeof value.Jerusalem_in === "string" &&
    "Jerusalem_out" in value && typeof value.Jerusalem_out === "string" &&
    "TelAviv_in" in value && typeof value.TelAviv_in === "string" &&
    "TelAviv_out" in value && typeof value.TelAviv_out === "string" &&
    "BeerSheva_in" in value && typeof value.BeerSheva_in === "string" &&
    "BeerSheva_out" in value && typeof value.BeerSheva_out === "string" &&
    "Hayfa_in" in value && typeof value.Hayfa_in === "string" &&
    "Hayfa_out" in value && typeof value.Hayfa_out === "string"
  );
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function getDayName(dateStr: string): string {
  const days = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  return days[new Date(dateStr).getDay()];
}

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

type CityTimesResult =
  | { date: string; times: IsraeliCityTimes }
  | { date: string; error: true };

interface Props {
  records: ShabatEnteExit[];
}

export default function EventViewer({ records: serverRecords }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [records, setRecords] = useState<ShabatEnteExit[]>(serverRecords);
  const [futureEventIndex, setFutureEventIndex] = useState(0);
  const [eventIndex, setEventIndex] = useState(0);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [fromLocal, setFromLocal] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [storageNotice, setStorageNotice] = useState("");
  const [cityStorageError, setCityStorageError] = useState("");
  const [citySearch, setCitySearch] = useState("");
  const [selectedCityIds, setSelectedCityIds] = useState<number[]>([]);
  const [rememberCity, setRememberCity] = useState(false);
  const [rememberCityError, setRememberCityError] = useState("");
  const [recentCityIds, setRecentCityIds] = useState<number[]>([]);
  const [cityTimesById, setCityTimesById] = useState<Record<number, CityTimesResult>>({});
  const [cityRetry, setCityRetry] = useState(0);
  const cityTimesCache = useRef<{ date: string; times: Map<number, IsraeliCityTimes> }>({
    date: "",
    times: new Map(),
  });
  const [shareMessage, setShareMessage] = useState("");
  const [manualShareText, setManualShareText] = useState("");

  useEffect(() => {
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
        setRememberCity(true);
        setSelectedCityIds([...new Set(ids)]);
      }
    } catch (error) {
      console.error("Failed to load remembered cities", error);
      setRememberCityError("לא ניתן לטעון את היישובים השמורים במכשיר.");
    }
    if (updateCityIds) setSelectedCityIds(updateCityIds);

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

    const computeFutureIndex = (recs: ShabatEnteExit[]) =>
      Math.max(
        0,
        recs.findIndex(
          (r) => new Date(r.date).getTime() > Date.now() - 86400000,
        ),
      );

    if (serverRecords.length > 0) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(serverRecords));
        localStorage.setItem(LS_KEY_DATE, new Date().toISOString());
      } catch (error) {
        console.error("Failed to save Shabbat data locally", error);
        setStorageNotice("המידע מוצג, אך לא ניתן לשמור עותק במכשיר לשימוש ללא רשת.");
      }

      const fi = computeFutureIndex(serverRecords);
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
        const fi = computeFutureIndex(parsed);
        const event = searchParams.get("event");
        const slugIndex = event ? findBySlug(parsed, event) : -1;
        const initial = slugIndex >= 0 ? slugIndex : fi;
        setRecords(parsed);
        setFutureEventIndex(fi);
        setEventIndex(initial);
        router.replace(`/?event=${toEventSlug(parsed[initial])}`, { scroll: false });
        setFromLocal(true);
      } catch (error) {
        console.error("Failed to load locally saved Shabbat data", error);
        setLoadError("לא ניתן לטעון את זמני השבת והחג. בדקו את החיבור לאינטרנט ונסו שוב.");
      }
    }
    setDataLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const eventDate = currentEvent?.date.slice(0, 10);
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
    if (cityTimesCache.current.date !== date) {
      cityTimesCache.current = { date, times: new Map() };
    }
    const cache = cityTimesCache.current.times;
    const cachedResults: Record<number, CityTimesResult> = {};
    const pending: number[] = [];
    for (const id of selectedCityIds) {
      const times = cache.get(id);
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
          cache.set(cityId, result);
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

  function changeRememberCity(enabled: boolean) {
    if (enabled) {
      if (saveRememberedCities(selectedCityIds)) setRememberCity(true);
      return;
    }

    try {
      localStorage.removeItem(REMEMBERED_CITY_KEY);
      setRememberCity(false);
      setRememberCityError("");
    } catch (error) {
      console.error("Failed to remove remembered cities", error);
      setRememberCityError("לא ניתן לבטל את שמירת היישובים במכשיר.");
    }
  }

  function chooseCity(city: IsraeliCity) {
    setShareMessage("");
    setManualShareText("");
    if (!selectedCityIds.includes(city.geonameId)) {
      const updatedSelected = [...selectedCityIds, city.geonameId];
      setSelectedCityIds(updatedSelected);
      if (rememberCity) saveRememberedCities(updatedSelected);
    }
    setCitySearch("");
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

  function removeSelectedCity(cityId: number) {
    const updatedSelected = selectedCityIds.filter((id) => id !== cityId);
    setSelectedCityIds(updatedSelected);
    if (rememberCity) saveRememberedCities(updatedSelected);
    setShareMessage("");
    setManualShareText("");
  }

  function navigate(newIndex: number) {
    if (!dataLoaded || !records[newIndex]) return;
    setShareMessage("");
    setManualShareText("");
    setEventIndex(newIndex);
    router.replace(`/?event=${toEventSlug(records[newIndex])}`, {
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
      : `${currentEvent.type} — ${currentEvent.parasha}`;
    const message = `🕯️ זמני ${eventName}
${currentEvent.heb_date} · ${formatDate(currentEvent.date)}

זמני הערים הבאות: המשרד לשירותי הדת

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

  return (
    <>
      <header className={styles.header}>
        <h1>כניסת ויציאת שבת וחג</h1>
      </header>

      <nav className={styles.nav}>
        <button onClick={goBack} disabled={!dataLoaded || !currentEvent}>
          <span>הקודם</span>
          {eventPosition < 0 && (
            <span className={styles.badge}>{eventPosition}</span>
          )}
        </button>
        <button onClick={goNear} disabled={!dataLoaded || !currentEvent}>
          <span>מועד הקרוב</span>
        </button>
        <button onClick={goNext} disabled={!dataLoaded || !currentEvent}>
          <span>הבא</span>
          {eventPosition > 0 && (
            <span className={styles.badge}>{eventPosition}</span>
          )}
        </button>
      </nav>

      <main className={styles.main}>
        {storageNotice && <p className={styles.notice} role="status">{storageNotice}</p>}
        {loadError ? (
          <div className={styles.notice}>
            <p role="alert">{loadError}</p>
            <button onClick={() => window.location.reload()}>נסה שוב</button>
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
                <div>{formatDate(currentEvent.date)}</div>
              </div>
              <div className={styles.dataCaptionItem}>
                {currentEvent.type === "שבת" && (
                  <span>{currentEvent.type + "  פרשת "}</span>
                )}
                <span>{currentEvent.parasha} </span>
                {isHoliday && (
                  <span style={{ fontWeight: "bold" }}>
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
                      ערים קבועות · המשרד לשירותי הדת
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
              <label className={styles.cityPickerLabel} htmlFor="city-search">
                חפש עיר או יישוב להשוואה
              </label>
              <input
                id="city-search"
                className={styles.citySearchInput}
                type="search"
                autoComplete="off"
                placeholder="חפש יישוב בישראל"
                value={citySearch}
                onChange={(event) => setCitySearch(event.target.value)}
              />
              {cityResults.length > 0 && (
                <ul className={styles.cityResults}>
                  {cityResults.map((city) => (
                    <li key={city.geonameId}>
                      <button
                        type="button"
                        className={styles.cityResultButton}
                        onClick={() => chooseCity(city)}
                      >
                        {city.displayName}
                        {selectedCityIds.includes(city.geonameId) ? (
                          <span className={styles.cityAlreadyShown}>כבר נוסף</span>
                        ) : BUILT_IN_CITY_IDS.has(city.geonameId) && (
                          <span className={styles.cityAlreadyShown}>קיימת בטבלה ממקור אחר</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {normalizedCitySearch && cityResults.length === 0 && (
                <p className={styles.cityHelp}>לא נמצאו יישובים תואמים.</p>
              )}
              {recentCities.length > 0 && (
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
              )}
              <label className={styles.rememberCity}>
                <input
                  type="checkbox"
                  checked={rememberCity}
                  onChange={(event) => changeRememberCity(event.target.checked)}
                />
                <span>זכור את היישובים הנבחרים לאחר רענון</span>
              </label>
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
              <p className={styles.cityHelp}>
                ארבע הערים הקבועות הן ממשרד הדתות. היישובים שנבחרו מתווספים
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
            </div>
          </section>
        ) : (
          <div className={styles.loading}>
            <span>טוען נתונים...</span>
          </div>
        )}
      </main>

      <div className={styles.shareArea}>
        <button className={styles.shareBtn} onClick={share} disabled={!dataLoaded || !currentEvent}>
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
          <span className={fromLocal ? styles.sourceLocal : styles.sourceFresh}>
            זמני ארבע הערים הקבועות נלקחו מ{" "}
          </span>
          <a
            className={styles.hLink}
            href="https://data.gov.il/he/datasets?orgs=religion-office"
            target="_blank"
            rel="noopener noreferrer"
          >
            המשרד לשירותי הדת
          </a>
          {fromLocal && <span> (עותק שמור במכשיר; לא ניתן לטעון מידע מהשרת)</span>}
        </footer>
      )}
    </>
  );
}
