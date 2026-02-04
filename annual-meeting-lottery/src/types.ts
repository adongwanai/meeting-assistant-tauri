export interface Participant {
    id: string;
    name: string;
    department?: string;
}

export interface Prize {
    id: string;
    name: string;
    count: number;
    image?: string;
}

export interface Winner {
    prizeId: string;
    participant: Participant;
    timestamp: number;
}

export type AppState = 'config' | 'drawing' | 'results';
