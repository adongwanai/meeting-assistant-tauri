import React from 'react';
import type { Prize, Winner } from '../types';
import { Download, RefreshCw } from 'lucide-react';

interface LotteryResultsProps {
    winners: Winner[];
    prizes: Prize[];
    onReset: () => void;
}

export const LotteryResults: React.FC<LotteryResultsProps> = ({ winners, prizes, onReset }) => {
    const exportResults = () => {
        const csvContent = "data:text/csv;charset=utf-8,"
            + "Prize,Winner\n"
            + winners.map(w => {
                const prizeName = prizes.find(p => p.id === w.prizeId)?.name || 'Unknown Prize';
                return `${prizeName},${w.participant.name}`;
            }).join("\n");

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", "lottery_results.csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    // Group winners by prize
    const winnersByPrize: Record<string, Winner[]> = {};
    prizes.forEach(p => winnersByPrize[p.id] = []);
    winners.forEach(w => {
        if (winnersByPrize[w.prizeId]) {
            winnersByPrize[w.prizeId].push(w);
        }
    });

    return (
        <div className="max-w-4xl mx-auto p-8 h-full flex flex-col">
            <h1 className="text-4xl font-bold text-center mb-10 text-[--gold-primary]">Lottery Results</h1>

            <div className="flex-1 overflow-auto pr-2">
                {prizes.map((prize) => {
                    const prizeWinners = winnersByPrize[prize.id];
                    if (!prizeWinners || prizeWinners.length === 0) return null;

                    return (
                        <div key={prize.id} className="mb-8 premium-card p-6 border-[--gold-secondary]">
                            <h3 className="text-2xl font-bold mb-4 text-[--gold-secondary] border-b border-[#333] pb-2">
                                {prize.name}
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {prizeWinners.map((w, idx) => (
                                    <div key={idx} className="flex items-center gap-3 bg-[--bg-dark] p-3 rounded">
                                        <div className="w-8 h-8 rounded-full bg-[#333] flex items-center justify-center text-[--gold-primary] font-bold">
                                            {idx + 1}
                                        </div>
                                        <span className="text-lg">{w.participant.name}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className="flex justify-center gap-6 mt-8">
                <button
                    onClick={exportResults}
                    className="btn-primary flex items-center gap-2"
                >
                    <Download size={20} /> Export CSV
                </button>
                <button
                    onClick={onReset}
                    className="px-6 py-3 border border-[#444] rounded text-[--text-dim] hover:text-[--text-light] hover:border-[--text-light] transition-colors flex items-center gap-2"
                >
                    <RefreshCw size={20} /> Start Over
                </button>
            </div>
        </div>
    );
};
