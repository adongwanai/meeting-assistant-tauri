import React, { useState } from 'react';
import type { Participant, Prize } from '../types';
import { Plus, Trash2, Users, Gift, Play } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';

interface LotteryConfigProps {
    participants: Participant[];
    setParticipants: (p: Participant[]) => void;
    prizes: Prize[];
    setPrizes: (p: Prize[]) => void;
    onStart: () => void;
}

export const LotteryConfig: React.FC<LotteryConfigProps> = ({
    participants,
    setParticipants,
    prizes,
    setPrizes,
    onStart,
}) => {
    const [rawNames, setRawNames] = useState(participants.map(p => p.name).join('\n'));
    const [inputMode, setInputMode] = useState<'names' | 'prizes'>('names');

    const handleNamesChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const val = e.target.value;
        setRawNames(val);
        const names = val.split('\n').filter(n => n.trim() !== '');
        const newParticipants: Participant[] = names.map((name, idx) => ({
            id: `p-${idx}-${Date.now()}`, // Simple ID generation
            name: name.trim()
        }));
        setParticipants(newParticipants);
    };

    const addPrize = () => {
        const newPrize: Prize = {
            id: uuidv4(),
            name: 'New Prize',
            count: 1
        };
        setPrizes([...prizes, newPrize]);
    };

    const updatePrize = (id: string, field: keyof Prize, value: string | number) => {
        setPrizes(prizes.map(p => p.id === id ? { ...p, [field]: value } : p));
    };

    const removePrize = (id: string) => {
        setPrizes(prizes.filter(p => p.id !== id));
    };

    return (
        <div className="max-w-4xl mx-auto p-6 flex flex-col h-full">
            <h1 className="text-4xl font-bold text-center mb-8 bg-gradient-to-r from-[--gold-secondary] to-[--gold-primary] bg-clip-text text-transparent">
                Annual Meeting Lottery
            </h1>

            <div className="flex gap-4 mb-6 justify-center">
                <button
                    onClick={() => setInputMode('names')}
                    className={`flex items-center gap-2 px-6 py-2 rounded-lg transition-all ${inputMode === 'names'
                        ? 'bg-[--gold-secondary] text-black font-bold'
                        : 'bg-[--bg-card] text-[--text-dim] hover:text-[--text-light]'
                        }`}
                >
                    <Users size={20} />
                    Participants ({participants.length})
                </button>
                <button
                    onClick={() => setInputMode('prizes')}
                    className={`flex items-center gap-2 px-6 py-2 rounded-lg transition-all ${inputMode === 'prizes'
                        ? 'bg-[--gold-secondary] text-black font-bold'
                        : 'bg-[--bg-card] text-[--text-dim] hover:text-[--text-light]'
                        }`}
                >
                    <Gift size={20} />
                    Prizes ({prizes.reduce((acc, p) => acc + p.count, 0)})
                </button>
            </div>

            <div className="flex-1 overflow-auto premium-card p-6 mb-6">
                {inputMode === 'names' ? (
                    <div className="h-full flex flex-col">
                        <label className="mb-2 text-[--text-dim]">Paste names below (one per line):</label>
                        <textarea
                            className="w-full flex-1 bg-[--bg-dark] border border-[#333] rounded p-4 text-[--text-light] resize-none focus:border-[--gold-primary] outline-none"
                            value={rawNames}
                            onChange={handleNamesChange}
                            placeholder="Alice&#13;&#10;Bob&#13;&#10;Charlie..."
                        />
                    </div>
                ) : (
                    <div className="space-y-4">
                        {prizes.map((prize, idx) => (
                            <div key={prize.id} className="flex gap-4 items-center bg-[--bg-dark] p-4 rounded border border-[#333]">
                                <div className="w-8 h-8 rounded-full bg-[--gold-secondary] flex items-center justify-center text-black font-bold">
                                    {idx + 1}
                                </div>
                                <input
                                    type="text"
                                    value={prize.name}
                                    onChange={(e) => updatePrize(prize.id, 'name', e.target.value)}
                                    className="input-field flex-1"
                                    placeholder="Prize Name"
                                />
                                <input
                                    type="number"
                                    value={prize.count}
                                    onChange={(e) => updatePrize(prize.id, 'count', parseInt(e.target.value) || 0)}
                                    className="input-field w-24 text-center"
                                    min="1"
                                />
                                <button
                                    onClick={() => removePrize(prize.id)}
                                    className="text-[--red-bright] hover:text-[--red-deep] p-2"
                                >
                                    <Trash2 size={20} />
                                </button>
                            </div>
                        ))}
                        <button
                            onClick={addPrize}
                            className="w-full py-3 border border-dashed border-[--gold-secondary] text-[--gold-secondary] rounded hover:bg-[--gold-secondary] hover:text-black transition-colors flex items-center justify-center gap-2"
                        >
                            <Plus size={20} /> Add Prize Level
                        </button>
                    </div>
                )}
            </div>

            <div className="flex justify-center">
                <button
                    onClick={onStart}
                    disabled={participants.length === 0 || prizes.length === 0}
                    className="btn-primary text-xl px-12 py-4 flex items-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    <Play size={24} />
                    Start Lottery
                </button>
            </div>
        </div>
    );
};
