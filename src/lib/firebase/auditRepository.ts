import { collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { OperationType, getFirestoreForRole, handleFirestoreError } from "@/lib/firebase/client";
import { isMissingIndexError, mapAuditLog, type FirestoreAuditLog } from "@/lib/firebase/types";

export async function fetchAuditLogs(params: {
  uid: string;
  isAdmin: boolean;
  limitCount?: number;
}): Promise<FirestoreAuditLog[]> {
  const path = "auditLogs";
  const maxDocs = Math.min(params.limitCount ?? 20, 50);
  const activeDb = getFirestoreForRole(params.isAdmin);
  try {
    const q = params.isAdmin
      ? query(collection(activeDb, path), orderBy("createdAt", "desc"), limit(maxDocs))
      : query(
          collection(activeDb, path),
          where("ownerId", "==", params.uid),
          orderBy("createdAt", "desc"),
          limit(maxDocs)
        );

    let snap;
    try {
      snap = await getDocs(q);
    } catch (indexErr) {
      if (!params.isAdmin && isMissingIndexError(indexErr)) {
        console.warn(
          "Deploy firebase/firestore.indexes.json to enable server-side ordering for auditLogs queries."
        );
        snap = await getDocs(
          query(collection(activeDb, path), where("ownerId", "==", params.uid), limit(maxDocs))
        );
      } else {
        throw indexErr;
      }
    }

    const rows = snap.docs.map((d) => mapAuditLog(d.id, d.data()));
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
