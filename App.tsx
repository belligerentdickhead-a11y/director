import React, { useState, useCallback, useEffect } from 'react';
import { generateVideoScript, generateVeoPrompt } from './services/geminiService';
import { parseScriptFromFile } from './services/scriptParser';
import { VideoScript, MoodPreset, Scene, LyricLine, Project, ConsistentElement, ExportFile } from './types';
import { getProjects, saveProjects } from './services/projectService';
import LyricsInput from './components/LyricsInput';
import VideoScriptDisplay from './components/VideoScriptDisplay';
import ProjectsModal from './components/ProjectsModal';
import Loader from './components/Loader';
import { FilmIcon, FolderIcon } from './components/icons/Icons';

/**
 * Normalizes the timings of a generated video script to enforce 8-second intervals.
 * This function ensures each scene is a fixed length, suitable for VEO generation,
 * and that the entire script perfectly matches the total song duration.
 * @param script The raw VideoScript object from the AI.
 * @param totalSeconds The total duration of the song.
 * @returns A new VideoScript object with corrected scene timings.
 */
const normalizeScriptTimings = (script: VideoScript, totalSeconds: number): VideoScript => {
  if (!script || !script.scenes || script.scenes.length === 0) {
    return script;
  }

  const correctedScenes = script.scenes.map((scene, index) => {
    const startTime = index * 8;
    // The end time is the start time + 8, but it cannot exceed the total song length.
    const endTime = Math.min((index + 1) * 8, totalSeconds);
    return {
      ...scene,
      sceneNumber: index + 1, // Enforce correct scene numbering
      startTimeSeconds: startTime,
      endTimeSeconds: endTime,
    };
  });

  // Final check: ensure the last scene ends exactly at the total duration.
  // This handles cases where the last interval is shorter than 8 seconds.
  if (correctedScenes.length > 0) {
    correctedScenes[correctedScenes.length - 1].endTimeSeconds = totalSeconds;
  }

  return { ...script, scenes: correctedScenes };
};

const formatTime = (totalSeconds: number | undefined): string => {
  if (totalSeconds === undefined || isNaN(totalSeconds)) {
    return '00:00';
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

/**
 * Formats the VideoScript object into a human-readable string for saving as a .txt file.
 * @param script The VideoScript object.
 * @returns A formatted string representing the entire script.
 */
const formatScriptForSaving = (script: VideoScript): string => {
  let content = `Title: ${script.title}\n`;
  content += `Mood: ${script.overallMood}\n`;
  
  if (script.analysis) {
    content += `\n----------------------------------------\n`;
    content += `SONG ANALYSIS\n`;
    content += `----------------------------------------\n\n`;
    content += `Tempo: ${script.analysis.bpm} BPM\n`;
    content += `Key: ${script.analysis.musicalKey}\n`;
    content += `Dynamics: ${script.analysis.dynamics}\n`;
    content += `Instrumentation: ${script.analysis.instrumentation.join(', ')}\n`;
    content += `Lyrical Themes: ${script.analysis.lyricalThemes.join(', ')}\n\n`;
    content += `Suggested Color Palette:\n`;
    script.analysis.suggestedColorPalette.forEach(color => {
      content += `- ${color.hex.toUpperCase()}: ${color.reason}\n`;
    });
  }

  content += `\n========================================\n`;
  content += `VIDEO SCRIPT\n`;
  content += `========================================\n\n`;

  script.scenes.forEach(scene => {
    content += `SCENE ${scene.sceneNumber}\n`;
    content += `Time: ${formatTime(scene.startTimeSeconds)} - ${formatTime(scene.endTimeSeconds)}\n`;
    if (scene.transition) {
      content += `Transition: ${scene.transition}\n`;
    }
    if (scene.cameraAngle) {
      content += `Camera Angle: ${scene.cameraAngle}\n`;
    }
    
    content += `\nDescription:\n${scene.description}\n`;

    content += `\nLyrics:\n`;
    if (Array.isArray(scene.correspondingLyrics)) {
        if (scene.correspondingLyrics.length > 0) {
            scene.correspondingLyrics.forEach((line: LyricLine) => {
                content += `[${formatTime(line.timestampSeconds)}] ${line.text}\n`;
            });
        } else {
            content += `(No lyrics for this scene)\n`;
        }
    } else {
      content += `${scene.correspondingLyrics}\n`;
    }
    
    content += `\nVEO Prompt:\n${scene.veoPrompt}\n`;
    content += `\n---\n\n`;
  });

  return content;
};


const App: React.FC = () => {
  // Master project list and current session state
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  // Current workspace state
  const [lyrics, setLyrics] = useState<string>('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [songLength, setSongLength] = useState<{ minutes: string; seconds: string }>({ minutes: '03', seconds: '30' });
  const [videoScript, setVideoScript] = useState<VideoScript | null>(null);
  const [moodPreset, setMoodPreset] = useState<MoodPreset>('Cinematic');
  const [consistentElements, setConsistentElements] = useState<ConsistentElement[]>([]);
  
  // UI State
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isProjectsModalOpen, setIsProjectsModalOpen] = useState(false);
  const [isRegeneratingAll, setIsRegeneratingAll] = useState<boolean>(false);
  const [regenerationProgress, setRegenerationProgress] = useState<{current: number, total: number} | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{ type: 'script' | 'project'; message: string } | null>(null);


  // Load projects from localStorage on initial render
  useEffect(() => {
    setProjects(getProjects());
  }, []);

  // Save projects to localStorage whenever the list changes
  useEffect(() => {
    saveProjects(projects);
  }, [projects]);


  const totalSeconds = (parseInt(songLength.minutes || '0', 10) * 60) + parseInt(songLength.seconds || '0', 10);

  const handleAnalyze = useCallback(async () => {
    if (!lyrics.trim() && !audioFile) {
      setError('Please enter lyrics or upload an audio file.');
      return;
    }

    if (totalSeconds <= 0) {
        setError('Please enter a valid song length greater than zero.');
        return;
    }
    
    setIsLoading(true);
    setError(null);
    setVideoScript(null); // Clear previous script before fetching new one

    try {
      const rawScript = await generateVideoScript({ lyrics, audioFile }, totalSeconds, moodPreset, consistentElements);
      const normalizedScript = normalizeScriptTimings(rawScript, totalSeconds);
      setVideoScript(normalizedScript);
    } catch (err) {
      console.error(err);
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('An unknown error occurred. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [lyrics, audioFile, totalSeconds, moodPreset, consistentElements]);
  
  const handleLoadScript = useCallback(async (file: File) => {
    setIsLoading(true);
    setError(null);
    setVideoScript(null);

    try {
        const content = await file.text();
        if (!content) {
            throw new Error("The selected file is empty.");
        }

        // When importing a script, we are in a new, unsaved project state
        setActiveProjectId(null);
        setLyrics(''); // Reset fields not present in all formats
        setAudioFile(null);
        setAudioFileName(null);

        if (file.name.endsWith('.json')) {
            const loadedData: ExportFile = JSON.parse(content);
            if (!loadedData.script || !loadedData.consistentElements || !loadedData.fileFormatVersion) {
                throw new Error("Invalid project file format. Missing required fields.");
            }
            setVideoScript(loadedData.script);
            setConsistentElements(loadedData.consistentElements || []);
            setMoodPreset(loadedData.script.overallMood as MoodPreset || 'Cinematic');
        } else if (file.name.endsWith('.txt')) {
            const loadedScript = parseScriptFromFile(content);
            setVideoScript(loadedScript);
            setMoodPreset(loadedScript.overallMood as MoodPreset || 'Cinematic');
            setConsistentElements([]); // Old format doesn't have consistent elements
        } else {
            throw new Error("Unsupported file type. Please upload a .json project file or a .txt script file.");
        }
    } catch (err) {
        console.error(err);
        if (err instanceof Error) {
            setError(err.message);
        } else {
            setError('An unknown error occurred while loading the file.');
        }
    } finally {
        setIsLoading(false);
    }
  }, []);

  const handleUpdateScenes = useCallback((newScenes: Scene[]) => {
    setVideoScript(prevScript => {
      if (!prevScript) return null;
      return { ...prevScript, scenes: newScenes };
    });
  }, []);
  
  const handleRegenerateAllPrompts = useCallback(async () => {
    if (!videoScript || !window.confirm("This will regenerate VEO prompts for all scenes using the latest context. This may take some time. Continue?")) {
        return;
    }

    setIsRegeneratingAll(true);
    setError(null);
    
    const scenes = videoScript.scenes;
    // Create a mutable copy that we can update and use to set state progressively
    const newScenes = [...scenes]; 
    
    const musicalContext = videoScript.analysis ? {
        dynamics: videoScript.analysis.dynamics,
        instrumentation: videoScript.analysis.instrumentation,
        musicalKey: videoScript.analysis.musicalKey,
        bpm: videoScript.analysis.bpm
    } : undefined;

    try {
        for (let i = 0; i < scenes.length; i++) {
            setRegenerationProgress({ current: i + 1, total: scenes.length });
            const currentScene = scenes[i];
            const previousSceneDescription = i > 0 ? scenes[i - 1].description : undefined;
            const nextSceneDescription = i < scenes.length - 1 ? scenes[i + 1].description : undefined;

            const newPrompt = await generateVeoPrompt({
                description: currentScene.description,
                cameraAngle: currentScene.cameraAngle,
                overallMood: videoScript.overallMood,
                consistentElements: consistentElements,
                previousSceneDescription: previousSceneDescription,
                nextSceneDescription: nextSceneDescription,
                musicalContext: musicalContext,
            });

            newScenes[i] = { ...newScenes[i], veoPrompt: newPrompt };

            // Update the state progressively to show real-time updates on screen
            setVideoScript(prev => prev ? { ...prev, scenes: [...newScenes] } : null);
        }
    } catch (err) {
        console.error(err);
        const sceneNum = regenerationProgress?.current || (scenes.length > 0 ? 1 : 0);
        const errorMessage = err instanceof Error ? err.message : 'An unknown error occurred.';
        setError(`Failed to regenerate prompt for Scene ${sceneNum}: ${errorMessage}`);
    } finally {
        setIsRegeneratingAll(false);
        setRegenerationProgress(null);
    }
  }, [videoScript, consistentElements, regenerationProgress]);


  const handleExportScript = useCallback(() => {
    if (!videoScript) return;
    setExportFeedback({ type: 'script', message: 'Exporting...' });

    setTimeout(() => {
        const filename = `${videoScript.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_script.txt`;
        const scriptText = formatScriptForSaving(videoScript);
        const blob = new Blob([scriptText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        setExportFeedback({ type: 'script', message: 'Exported!' });
        setTimeout(() => setExportFeedback(null), 2000);
    }, 100);
  }, [videoScript]);

  const handleExportProject = useCallback(() => {
    if (!videoScript) return;
    setExportFeedback({ type: 'project', message: 'Exporting...' });

    setTimeout(() => {
        const exportData: ExportFile = {
            fileFormatVersion: 1,
            script: videoScript,
            consistentElements: consistentElements,
        };

        const filename = `${videoScript.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_project.json`;
        const jsonString = JSON.stringify(exportData, null, 2); // Pretty-print for readability
        const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        setExportFeedback({ type: 'project', message: 'Exported!' });
        setTimeout(() => setExportFeedback(null), 2000);
    }, 100);
  }, [videoScript, consistentElements]);

  const resetWorkspace = () => {
    setActiveProjectId(null);
    setVideoScript(null);
    setLyrics('');
    setAudioFile(null);
    setAudioFileName(null);
    setSongLength({ minutes: '03', seconds: '30' });
    setMoodPreset('Cinematic');
    setConsistentElements([]);
    setError(null);
  };

  const handleStartNew = useCallback((bypassConfirm = false) => {
    if (bypassConfirm || window.confirm("Are you sure you want to start a new script? Any unsaved changes will be lost.")) {
      resetWorkspace();
    }
  }, []);
  
  // Project Management Handlers
  const handleSaveProject = () => {
    const currentProject = activeProjectId ? projects.find(p => p.id === activeProjectId) : null;
    const defaultName = currentProject?.name || (videoScript?.title ? `${videoScript.title}` : `New Project`);
    const newNameRaw = window.prompt("Project Name:", defaultName);

    if (!newNameRaw || !newNameRaw.trim()) {
      return; // User cancelled or entered an empty name.
    }

    const newName = newNameRaw.trim();

    // Find if another project with the same name exists (case-insensitive).
    // We must exclude the current project from this check if we are renaming it.
    const conflictingProject = projects.find(
      p => p.name.toLowerCase() === newName.toLowerCase() && p.id !== activeProjectId
    );

    if (conflictingProject) {
      const confirmOverwrite = window.confirm(
        `A project named "${conflictingProject.name}" already exists. Do you want to overwrite it?`
      );
      if (!confirmOverwrite) {
        return; // User cancelled the overwrite.
      }
    }
    
    // At this point, we either have no conflict, or the user has agreed to overwrite.

    // If we're updating the currently active project
    if (currentProject) {
      const updatedProjects = projects
        // First, remove the project that will be overwritten, if any.
        .filter(p => p.id !== conflictingProject?.id)
        // Then, map over the remaining projects and update the active one.
        .map(p =>
          p.id === activeProjectId
            ? { ...p, name: newName, lyrics, songLength, moodPreset, videoScript, consistentElements, audioFileName: audioFile?.name || audioFileName }
            : p
        );
      setProjects(updatedProjects);
    } else { // If we're creating a new project
      const newProject: Project = {
        id: Date.now().toString(),
        createdAt: new Date().toISOString(),
        name: newName,
        lyrics,
        songLength,
        moodPreset,
        videoScript,
        consistentElements,
        audioFileName: audioFile?.name || null
      };
      
      // Add the new project and filter out the one being overwritten, if any.
      const updatedProjects = [newProject, ...projects.filter(p => p.id !== conflictingProject?.id)];
      setProjects(updatedProjects);
      setActiveProjectId(newProject.id);
    }
  };


  const handleLoadProject = (projectId: string) => {
    const projectToLoad = projects.find(p => p.id === projectId);
    if (projectToLoad) {
      setLyrics(projectToLoad.lyrics);
      setAudioFile(null); // Cannot restore file object from localStorage
      setAudioFileName(projectToLoad.audioFileName); // For display purposes
      setSongLength(projectToLoad.songLength);
      setVideoScript(projectToLoad.videoScript);
      setMoodPreset(projectToLoad.moodPreset);
      setConsistentElements(projectToLoad.consistentElements || []);
      setActiveProjectId(projectToLoad.id);
      setError(null);
      setIsProjectsModalOpen(false);
    }
  };

  const handleDeleteProject = (projectId: string) => {
    setProjects(projects.filter(p => p.id !== projectId));
    if (activeProjectId === projectId) {
      // If the active project is deleted, reset the workspace
      resetWorkspace();
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-200 font-sans p-4 sm:p-6 lg:p-8">
      <ProjectsModal
        isOpen={isProjectsModalOpen}
        projects={projects}
        onClose={() => setIsProjectsModalOpen(false)}
        onLoad={handleLoadProject}
        onDelete={handleDeleteProject}
      />
      <div className="max-w-4xl mx-auto">
        <header className="text-center mb-8">
          <div className="flex items-center justify-center gap-4 mb-2">
            <FilmIcon className="w-10 h-10 text-indigo-400" />
            <h1 className="text-4xl sm:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-cyan-400">
              AI Music Video Director
            </h1>
             <button 
                onClick={() => setIsProjectsModalOpen(true)}
                className="p-2 rounded-full text-slate-400 hover:bg-slate-700 hover:text-indigo-400 transition-colors"
                aria-label="Open projects"
                title="My Projects"
              >
                <FolderIcon className="w-8 h-8"/>
              </button>
          </div>
          <p className="text-slate-400 text-lg">
            Deeply analyze any song and generate a complete, cinematic music video script with VEO prompts.
          </p>
        </header>

        <main>
          {!videoScript && !isLoading && (
            <div className="bg-slate-800/50 rounded-lg shadow-2xl p-6 border border-slate-700 backdrop-blur-sm mb-8">
                <LyricsInput
                lyrics={lyrics}
                setLyrics={setLyrics}
                audioFile={audioFile}
                setAudioFile={setAudioFile}
                audioFileName={audioFileName}
                setAudioFileName={setAudioFileName}
                songLength={songLength}
                setSongLength={setSongLength}
                selectedMood={moodPreset}
                setSelectedMood={setMoodPreset}
                consistentElements={consistentElements}
                setConsistentElements={setConsistentElements}
                onSubmit={handleAnalyze}
                onLoadScript={handleLoadScript}
                isLoading={isLoading}
                />
            </div>
          )}


          {isLoading && (
            <div className="flex flex-col items-center justify-center text-center p-8">
              <Loader />
              <p className="mt-4 text-lg text-slate-300 animate-pulse">
                Analyzing your song and storyboarding your vision...
              </p>
            </div>
          )}

          {error && (
            <div className="bg-red-900/50 border border-red-700 text-red-200 p-4 rounded-lg relative my-4" role="alert">
              <div className="flex">
                <div className="py-1">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-red-400 mr-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div>
                  <p className="font-bold text-red-300">An Error Occurred</p>
                  <p className="text-sm mt-1">{error}</p>
                </div>
              </div>
            </div>
          )}


          {videoScript && !isLoading && (
            <div className="mt-10">
              <VideoScriptDisplay 
                script={videoScript} 
                consistentElements={consistentElements}
                onUpdateScenes={handleUpdateScenes}
                onExportScript={handleExportScript}
                onExportProject={handleExportProject}
                onSaveProject={handleSaveProject}
                onStartNew={handleStartNew}
                onRegenerateAllPrompts={handleRegenerateAllPrompts}
                isRegeneratingAll={isRegeneratingAll}
                regenerationProgress={regenerationProgress}
                exportFeedback={exportFeedback}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default App;