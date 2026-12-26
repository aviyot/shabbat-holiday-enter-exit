import { Suspense } from "react";
import type { ShabatRecord } from "@/lib/types";
import { fetchShabatData } from "@/lib/fetchShabatData";
import EventViewer from "./EventViewer";
import styles from "./page.module.css";

async function PageContent() {
  let records: ShabatRecord[];
  try {
    records = await fetchShabatData();
  } catch (error) {
    console.error("Failed to load Shabbat data", error);
    records = [];
  }

  return <EventViewer records={records} />;
}

function PageFallback() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>כניסת ויציאת שבת וחג</h1>
      </header>
      <main className={styles.main}>
        <div className={styles.loading}>
          <span>טוען נתונים...</span>
        </div>
      </main>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<PageFallback />}>
      <PageContent />
    </Suspense>
  );
}
