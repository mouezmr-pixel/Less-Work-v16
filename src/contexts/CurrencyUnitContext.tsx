import React, { createContext, useContext, useState, useCallback } from 'react';
import { CurrencyDisplayUnit } from '../types/index.ts';

const STORAGE_KEY = 'less_work_currency_unit';

function readStoredUnit(): CurrencyDisplayUnit {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(STORAGE_KEY);
      if (val === 'centime' || val === 'dzd') return val;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'dzd';
}

interface CurrencyUnitContextValue {
  unit: CurrencyDisplayUnit;
  setUnit: (unit: CurrencyDisplayUnit) => void;
  toggleUnit: () => void;
}

const CurrencyUnitContext = createContext<CurrencyUnitContextValue>({
  unit: 'dzd',
  setUnit: () => {},
  toggleUnit: () => {},
});

export const CurrencyUnitProvider: React.FC<{
  children: React.ReactNode;
  defaultUnit?: CurrencyDisplayUnit;
}> = ({ children, defaultUnit }) => {
  const [unit, setUnitState] = useState<CurrencyDisplayUnit>(
    () => defaultUnit || readStoredUnit()
  );

  const setUnit = useCallback((next: CurrencyDisplayUnit) => {
    setUnitState(next);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleUnit = useCallback(() => {
    setUnit(unit === 'dzd' ? 'centime' : 'dzd');
  }, [unit, setUnit]);

  return (
    <CurrencyUnitContext.Provider value={{ unit, setUnit, toggleUnit }}>
      {children}
    </CurrencyUnitContext.Provider>
  );
};

export function useCurrencyUnit(): CurrencyUnitContextValue {
  return useContext(CurrencyUnitContext);
}
