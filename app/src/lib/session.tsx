// Who is using the app, shared by every screen: a signed-in grown-up, or on the family iPad,
// the kid who tapped their photo.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, type Device, type Me } from "./api";

type Session = {
  me: Me | null;
  /** Whether this is the family iPad, and which kid is using it. */
  device: Device;
  loading: boolean;
  refresh: () => Promise<void>;
  setMe: (me: Me | null) => void;
  setDevice: (device: Device) => void;
};

const NO_DEVICE: Device = { familyIpad: false, kid: null };
const SessionContext = createContext<Session>({
  me: null, device: NO_DEVICE, loading: true, refresh: async () => {}, setMe: () => {}, setDevice: () => {},
});

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [device, setDevice] = useState<Device>(NO_DEVICE);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const [who, here] = await Promise.allSettled([api.me(), api.device()]);
    if (who.status === "fulfilled") setMe(who.value);
    else if (who.reason instanceof ApiError && who.reason.status === 401) setMe(null);
    if (here.status === "fulfilled") setDevice(here.value);
    setLoading(false);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <SessionContext.Provider value={{ me, device, loading, refresh, setMe, setDevice }}>{children}</SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
