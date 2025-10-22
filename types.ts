export type MoodPreset = 
  // Core
  'Cinematic' | 'Abstract' | 'Documentary' | 'High Energy' |
  // Genres
  'Pop' | 'Rock' | 'Hip Hop' | 'Electronic' | 'Folk/Acoustic' |
  // Moods
  'Romantic' | 'Melancholic' | 'Psychedelic' |
  // Artistic Styles
  'Film Noir' | 'Vaporwave' | 'Anime' | 'Wes Anderson' | 'Minimalist' | 'Gothic' | 'Surrealist' |
  'Horror' | 'Thriller' | 'Cyberpunk' | 'Steampunk';

export interface LyricLine {
  text: string;
  timestampSeconds: number;
}

export interface Scene {
  sceneNumber: number;
  description: string;
  veoPrompt: string;
  correspondingLyrics: LyricLine[] | string;
  transition?: string;
  cameraAngle?: string;
  startTimeSeconds?: number;
  endTimeSeconds?: number;
  generatedFrameBase64?: string | null;
  referenceImageBase64?: string | null;
  referenceImageMimeType?: string | null;
  nextSceneNumber?: number;
}

export interface ColorSuggestion {
    hex: string;
    reason: string;
}

export interface SongAnalysis {
    bpm: number;
    musicalKey: string;
    instrumentation: string[];
    dynamics: string;
    lyricalThemes: string[];
    suggestedColorPalette: ColorSuggestion[];
}

export interface VideoScript {
  title: string;
  overallMood: string;
  scenes: Scene[];
  analysis?: SongAnalysis;
}

export interface ConsistentElement {
  id: string;
  name: string;
  description: string;
  imageBase64?: string | null;
  imageMimeType?: string | null;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  lyrics: string;
  songLength: { minutes: string; seconds: string };
  moodPreset: MoodPreset;
  videoScript: VideoScript | null;
  audioFileName: string | null;
  consistentElements: ConsistentElement[];
}

export interface ExportFile {
  fileFormatVersion: number;
  script: VideoScript;
  consistentElements: ConsistentElement[];
}