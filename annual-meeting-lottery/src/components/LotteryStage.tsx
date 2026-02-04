import React, { useState, useEffect, useRef } from 'react';
import type { Participant, Prize, Winner } from '../types';
import confetti from 'canvas-confetti';
import { ChevronRight } from 'lucide-react';

interface LotteryStageProps {
    participants: Participant[];
    currentPrize: Prize;
    onDrawComplete: (winners: Winner[]) => void;
    onSkip: () => void;
}

export const LotteryStage: React.FC<LotteryStageProps> = ({
    participants,
    currentPrize,
    onDrawComplete,
    onSkip, // If we want to skip or go to next manually
}) => {
    const [isRolling, setIsRolling] = useState(false);
    const [displayNames, setDisplayNames] = useState<string[]>([]);
    const [winners, setWinners] = useState<Winner[]>([]);
    const [showWinners, setShowWinners] = useState(false);
    const intervalRef = useRef<number | null>(null);

    useEffect(() => {
        // Initial random names to show "potential"
        const count = currentPrize.count;
        setDisplayNames(Array(count).fill('???'));
    }, [currentPrize]);

    const startRoll = () => {
        if (participants.length < currentPrize.count) {
            alert('Not enough participants remaining!');
            return;
        }
        setIsRolling(true);
        setShowWinners(false);

        // Rolling effect
        intervalRef.current = window.setInterval(() => {
            const randomNames = [];
            for (let i = 0; i < currentPrize.count; i++) {
                const randomIndex = Math.floor(Math.random() * participants.length);
                randomNames.push(participants[randomIndex].name);
            }
            setDisplayNames(randomNames);
        }, 50);

        // Stop automatically after random time (e.g., 3 seconds)
        setTimeout(stopRoll, 3000);
    };

    const stopRoll = () => {
        if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
        }

        // Select actual winners
        // Shuffle participants
        const shuffled = [...participants].sort(() => 0.5 - Math.random());
        const selected = shuffled.slice(0, currentPrize.count);

        const newWinners: Winner[] = selected.map(p => ({
            prizeId: currentPrize.id,
            participant: p,
            timestamp: Date.now()
        }));

        setWinners(newWinners);
        setDisplayNames(selected.map(p => p.name));
        setIsRolling(false);
        setShowWinners(true);

        // Fire confetti
        confetti({
            particleCount: 150,
            spread: 70,
            origin: { y: 0.6 },
            colors: ['#FFD700', '#DC143C', '#FFF']
        });

        // Notify parent after delay to allow viewing
        // But maybe let user click "Next" explicitly
    };

    const handleNext = () => {
        if (winners.length > 0) {
            onDrawComplete(winners);
        } else {
            onSkip();
        }
    };

    return (
        <div className="flex flex-col items-center justify-center h-full p-8 text-center bg-[url('/bg-pattern.svg')]">
            <div className="mb-12 animate-pulse">
                <h2 className="text-2xl text-[--gold-secondary] mb-2 uppercase tracking-widest">Current Prize</h2>
                <div className="text-6xl font-bold text-transparent bg-clip-text bg-gradient-to-br from-[#fff] to-[#999]">
                    {currentPrize.name}
                </div>
                <div className="text-[--red-bright] mt-2 font-mono text-xl">
                    Quantity: {currentPrize.count}
                </div>
            </div>

            <div className="flex flex-wrap gap-6 justify-center max-w-5xl mb-12">
                {displayNames.map((name, idx) => (
                    <div
                        key={idx}
                        className={`
              w-64 h-32 flex items-center justify-center 
              bg-gradient-to-br from-[#2a2a2a] to-[#1a1a1a] 
              border-2 ${showWinners ? 'border-[--gold-primary] shadow-[0_0_30px_rgba(255,215,0,0.3)]' : 'border-[#444]'}
              rounded-xl text-2xl font-bold 
              transition-all duration-300
              ${isRolling ? 'scale-95 opacity-80 blur-[0.5px]' : 'scale-100 opacity-100'}
            `}
                    >
                        <span className="truncate px-4">{name}</span>
                    </div>
                ))}
            </div>

            <div className="flex gap-4 mt-8">
                {!showWinners ? (
                    <button
                        onClick={startRoll}
                        disabled={isRolling}
                        className="btn-primary text-2xl px-16 py-6 min-w-[300px]"
                    >
                        {isRolling ? 'Rolling...' : 'Draw Winners'}
                    </button>
                ) : (
                    <button
                        onClick={handleNext}
                        className="flex items-center gap-2 px-8 py-3 bg-[#333] hover:bg-[#444] text-[--gold-secondary] rounded-lg border border-[--gold-secondary] transition-colors text-xl"
                    >
                        Next Prize <ChevronRight />
                    </button>
                )}
            </div>
        </div>
    );
};
