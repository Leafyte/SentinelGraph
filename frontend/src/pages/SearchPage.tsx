import React, { useState } from 'react';
import { ArrowLeftRight, Users } from 'lucide-react';
import { TransactionExplorerPage } from './TransactionExplorerPage';
import { EntityExplorerPage } from './EntityExplorerPage';

/** Unit21 Unified Search Page combining Transactions and Entity Explorer. */
export const SearchPage: React.FC = () => {
  const [tab, setTab] = useState<'transactions' | 'entities'>('transactions');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#dedede]">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#070707]">Search</h1>
          <span className="font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-[5px] bg-[#f0fbfe] text-[#005870] border border-[#b1f8ff]">
            LEDGER &amp; ENTITIES
          </span>
        </div>

        <div className="inline-flex rounded-[6px] border border-[#dedede] bg-white p-0.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'transactions'}
            onClick={() => setTab('transactions')}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[4px] font-mono text-xs font-bold uppercase transition-colors ${
              tab === 'transactions' ? 'bg-[#070707] text-white' : 'text-[#696969] hover:text-[#070707]'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Transactions
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'entities'}
            onClick={() => setTab('entities')}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[4px] font-mono text-xs font-bold uppercase transition-colors ${
              tab === 'entities' ? 'bg-[#070707] text-white' : 'text-[#696969] hover:text-[#070707]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Entity Explorer
          </button>
        </div>
      </div>

      {tab === 'transactions' ? <TransactionExplorerPage /> : <EntityExplorerPage />}
    </div>
  );
};
