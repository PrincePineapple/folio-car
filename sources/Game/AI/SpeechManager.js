import { Events } from '../Events.js'
import { Game } from '../Game.js'

export class SpeechManager
{
    static getInstance()
    {
        return SpeechManager.instance
    }

    constructor()
    {
        if(SpeechManager.instance)
        {
            return SpeechManager.instance
        }
        
        SpeechManager.instance = this
        
        this.game = Game.getInstance()
        this.events = new Events()
        
        this.synth = null
        this.isSupported = false
        this.isInitialized = false
        
        this.voice = null
        this.rate = 1
        this.pitch = 1
        this.volume = 1
        
        this.currentUtterance = null
        this.isSpeaking = false
        this.isPaused = false
        
        this.checkSupport()
    }

    checkSupport()
    {
        if(typeof window !== 'undefined' && 'speechSynthesis' in window)
        {
            this.isSupported = true
            this.synth = window.speechSynthesis
            
            if(this.synth.onvoiceschanged !== undefined)
            {
                this.synth.onvoiceschanged = () => this.onVoicesChanged()
            }
            
            this.loadVoices()
        }
        else
        {
            this.isSupported = false
            console.warn('Web Speech API is not supported in this browser.')
        }
    }

    loadVoices()
    {
        if(!this.isSupported) return []
        
        const voices = this.synth.getVoices()
        
        if(voices.length > 0)
        {
            this.isInitialized = true
            this.selectDefaultVoice(voices)
            this.events.trigger('voicesLoaded', [ voices ])
        }
        
        return voices
    }

    onVoicesChanged()
    {
        this.loadVoices()
    }

    selectDefaultVoice(voices)
    {
        const preferredLangs = [ 'en-US', 'en-GB', 'en' ]
        
        for(const lang of preferredLangs)
        {
            const voice = voices.find(v => 
                v.lang === lang || 
                v.lang.startsWith(lang + '-') ||
                (v.name && v.name.toLowerCase().includes(lang.toLowerCase()))
            )
            if(voice)
            {
                this.voice = voice
                return voice
            }
        }
        
        if(voices.length > 0)
        {
            this.voice = voices[0]
        }
        
        return this.voice
    }

    getVoices()
    {
        if(!this.isSupported) return []
        return this.synth.getVoices()
    }

    setVoice(voiceOrName)
    {
        if(!this.isSupported) return false
        
        if(typeof voiceOrName === 'string')
        {
            const voices = this.getVoices()
            const voice = voices.find(v => 
                v.name === voiceOrName || 
                v.name.toLowerCase().includes(voiceOrName.toLowerCase())
            )
            if(voice)
            {
                this.voice = voice
                return true
            }
            return false
        }
        
        this.voice = voiceOrName
        return true
    }

    setRate(rate)
    {
        this.rate = Math.max(0.1, Math.min(10, rate))
    }

    setPitch(pitch)
    {
        this.pitch = Math.max(0, Math.min(2, pitch))
    }

    setVolume(volume)
    {
        this.volume = Math.max(0, Math.min(1, volume))
    }

    speak(text, options = {})
    {
        if(!this.isSupported)
        {
            console.warn('Speech synthesis not supported. Text:', text)
            return false
        }

        if(this.isSpeaking)
        {
            this.stop()
        }

        return new Promise((resolve, reject) =>
        {
            try
            {
                const utterance = new SpeechSynthesisUtterance(text)
                
                if(this.voice)
                {
                    utterance.voice = this.voice
                }
                utterance.rate = options.rate ?? this.rate
                utterance.pitch = options.pitch ?? this.pitch
                utterance.volume = options.volume ?? this.volume
                
                utterance.onstart = () =>
                {
                    this.isSpeaking = true
                    this.isPaused = false
                    this.currentUtterance = utterance
                    this.events.trigger('speakStart', [ text, options ])
                }
                
                utterance.onend = () =>
                {
                    this.isSpeaking = false
                    this.isPaused = false
                    this.currentUtterance = null
                    this.events.trigger('speakEnd', [ text ])
                    resolve({ success: true, text: text })
                }
                
                utterance.onerror = (event) =>
                {
                    this.isSpeaking = false
                    this.currentUtterance = null
                    this.events.trigger('speakError', [ event, text ])
                    reject({ success: false, error: event, text: text })
                }
                
                utterance.onpause = () =>
                {
                    this.isPaused = true
                    this.events.trigger('speakPause', [ text ])
                }
                
                utterance.onresume = () =>
                {
                    this.isPaused = false
                    this.events.trigger('speakResume', [ text ])
                }
                
                this.synth.speak(utterance)
            }
            catch(error)
            {
                reject({ success: false, error: error, text: text })
            }
        })
    }

    pause()
    {
        if(!this.isSupported || !this.isSpeaking) return false
        
        this.synth.pause()
        return true
    }

    resume()
    {
        if(!this.isSupported || !this.isPaused) return false
        
        this.synth.resume()
        return true
    }

    stop()
    {
        if(!this.isSupported) return false
        
        this.synth.cancel()
        this.isSpeaking = false
        this.isPaused = false
        this.currentUtterance = null
        this.events.trigger('speakStop', [])
        return true
    }

    speakWithFallback(text, options = {})
    {
        if(this.isSupported)
        {
            return this.speak(text, options)
        }
        
        console.log('Speech fallback (text only):', text)
        this.events.trigger('speakFallback', [ text, options ])
        
        return Promise.resolve({ 
            success: true, 
            text: text, 
            fallback: true 
        })
    }

    getStatus()
    {
        return {
            isSupported: this.isSupported,
            isInitialized: this.isInitialized,
            isSpeaking: this.isSpeaking,
            isPaused: this.isPaused,
            hasVoice: !!this.voice,
            voiceName: this.voice?.name || null,
            settings: {
                rate: this.rate,
                pitch: this.pitch,
                volume: this.volume
            }
        }
    }

    requestUserActivation()
    {
        if(!this.isSupported) return false
        
        if(this.synth.pending)
        {
            this.synth.resume()
        }
        
        return true
    }
}
