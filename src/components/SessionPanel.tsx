import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';

const PanelActivity = createContext(true);

export const useSessionPanelActive = () => useContext(PanelActivity);

export function SessionPanel({ active, children, className }: {
  active: boolean;
  children: ReactNode;
  className?: string;
}) {
  const parentActive = useSessionPanelActive();
  const visible = parentActive && active;
  const [visited, setVisited] = useState(visible);
  if (visible && !visited) setVisited(true);
  if (!visible && !visited) return null;

  return (
    <PanelActivity.Provider value={visible}>
      <div className={className} hidden={!active}>{children}</div>
    </PanelActivity.Provider>
  );
}
