import { useEffect } from 'react';
import { MainPage } from './pages/MainPage';
import { useConfigStore } from './store/configStore';
import './lib/handsontableZhCN';

function App() {
  const { loadFromLocalStorage } = useConfigStore();

  useEffect(() => {
    loadFromLocalStorage();
  }, [loadFromLocalStorage]);

  return <MainPage />;
}

export default App;