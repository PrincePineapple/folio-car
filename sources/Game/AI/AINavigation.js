import { Events } from '../Events.js'
import { Game } from '../Game.js'
import { AIPlayer } from './AIPlayer.js'
import { NarrationSystem } from './NarrationSystem.js'
import { Path } from './Path.js'
import { tourPaths, getPathByName, createPathFromData } from '../../data/tourPaths.js'
import gsap from 'gsap'

export class AINavigation
{
    static getInstance()
    {
        return AINavigation.instance
    }

    constructor()
    {
        if(AINavigation.instance)
        {
            return AINavigation.instance
        }
        
        AINavigation.instance = this
        
        this.game = Game.getInstance()
        this.events = new Events()
        
        this.isEnabled = false
        this.isActive = false
        this.isPaused = false
        
        this.aiPlayer = null
        this.narrationSystem = null
        
        this.currentTour = null
        this.availableTours = {}
        
        this.transitionDuration = 1.5
        this.isTransitioning = false
        
        this.originalPlayerState = null
        
        this.loadAvailableTours()
    }

    loadAvailableTours()
    {
        for(const [key, pathData] of Object.entries(tourPaths))
        {
            this.availableTours[key] = createPathFromData(pathData)
        }
        
        this.events.trigger('toursLoaded', [ this.availableTours ])
    }

    init()
    {
        if(this.aiPlayer) return
        
        this.narrationSystem = new NarrationSystem()
        
        this.events.trigger('initialized', [])
    }

    enable()
    {
        if(this.isEnabled) return
        
        this.isEnabled = true
        this.init()
        
        this.events.trigger('enabled', [])
    }

    disable()
    {
        if(!this.isEnabled) return
        
        this.stopTour()
        this.isEnabled = false
        
        this.events.trigger('disabled', [])
    }

    async startTour(tourName = 'defaultTour', options = {})
    {
        if(!this.isEnabled)
        {
            console.warn('AINavigation: System not enabled')
            return false
        }
        
        if(this.isTransitioning)
        {
            console.warn('AINavigation: Transition in progress')
            return false
        }
        
        const tourData = getPathByName(tourName)
        if(!tourData)
        {
            console.warn(`AINavigation: Tour '${tourName}' not found`)
            return false
        }
        
        this.isTransitioning = true
        
        try
        {
            await this.transitionToAIMode(options)
        }
        catch(error)
        {
            console.warn('AINavigation: Transition failed', error)
            this.isTransitioning = false
            return false
        }
        
        this.aiPlayer.setPath(tourData, 0)
        
        this.setupTourEvents()
        
        this.aiPlayer.startPath(0)
        
        this.currentTour = tourName
        this.isActive = true
        this.isTransitioning = false
        
        this.events.trigger('tourStarted', [ tourName, tourData ])
        
        return true
    }

    async transitionToAIMode(options = {})
    {
        return new Promise((resolve, reject) =>
        {
            this.originalPlayerState = {
                position: this.game.player.position.clone(),
                rotationY: this.game.player.rotationY,
                state: this.game.player.state
            }
            
            this.game.player.honk()
            
            if(options.silent !== true)
            {
                this.narrationSystem.narrate('Entering AI navigation mode. Let me show you around!', {
                    priority: 'high'
                })
            }
            
            gsap.delayedCall(0.5, () =>
            {
                this.game.player.state = this.game.player.constructor.STATE_LOCKED
                
                this.aiPlayer = new AIPlayer()
                
                this.aiPlayer.activate()
                
                this.game.ticker.events.on('tick', () =>
                {
                    this.update()
                }, 2)
                
                resolve()
            })
        })
    }

    async transitionToPlayerMode(options = {})
    {
        return new Promise((resolve, reject) =>
        {
            if(!this.aiPlayer)
            {
                resolve()
                return
            }
            
            if(options.silent !== true)
            {
                this.narrationSystem.narrate('AI navigation mode disabled. You are now in control.', {
                    priority: 'high'
                })
            }
            
            gsap.delayedCall(1, () =>
            {
                this.aiPlayer.deactivate()
                this.aiPlayer = null
                
                if(this.originalPlayerState)
                {
                    this.game.player.state = this.originalPlayerState.state
                }
                else
                {
                    this.game.player.state = this.game.player.constructor.STATE_DEFAULT
                }
                
                this.isActive = false
                this.isTransitioning = false
                
                resolve()
            })
        })
    }

    setupTourEvents()
    {
        this.aiPlayer.events.on('pointReached', (point, index) =>
        {
            if(point.narration)
            {
                this.narrationSystem.narratePoint(point)
            }
            
            this.events.trigger('pointReached', [ point, index, this.currentTour ])
        })

        this.aiPlayer.events.on('pathComplete', (lastPoint) =>
        {
            this.events.trigger('tourComplete', [ this.currentTour, lastPoint ])
            
            const tourData = getPathByName(this.currentTour)
            if(tourData && tourData.mode === 'loop')
            {
                this.narrationSystem.narrate('Tour completed. Starting again...', {
                    priority: 'normal'
                })
            }
            else
            {
                this.narrationSystem.narrate('Tour completed. Thank you for visiting!', {
                    priority: 'normal'
                })
            }
        })

        this.aiPlayer.events.on('waitStart', (point, duration) =>
        {
            this.events.trigger('waitStart', [ point, duration ])
        })

        this.aiPlayer.events.on('waiting', (remaining) =>
        {
            this.events.trigger('waiting', [ remaining ])
        })
    }

    stopTour(options = {})
    {
        if(!this.isActive && !this.aiPlayer) return
        
        if(this.aiPlayer)
        {
            this.aiPlayer.stopPath()
        }
        
        this.narrationSystem.stopAll()
        
        if(options.transition !== false)
        {
            this.transitionToPlayerMode(options)
        }
        else
        {
            this.isActive = false
        }
        
        this.currentTour = null
        
        this.events.trigger('tourStopped', [])
    }

    pause()
    {
        if(!this.isActive || this.isPaused) return false
        
        this.isPaused = true
        
        if(this.aiPlayer)
        {
            this.aiPlayer.pause()
        }
        
        this.narrationSystem.pause()
        
        this.events.trigger('paused', [])
        return true
    }

    resume()
    {
        if(!this.isActive || !this.isPaused) return false
        
        this.isPaused = false
        
        if(this.aiPlayer)
        {
            this.aiPlayer.resume()
        }
        
        this.narrationSystem.resume()
        
        this.events.trigger('resumed', [])
        return true
    }

    toggle()
    {
        if(this.isActive)
        {
            this.stopTour()
        }
        else
        {
            this.startTour()
        }
        
        return this.isActive
    }

    setTour(tourName)
    {
        const tourData = getPathByName(tourName)
        if(!tourData)
        {
            console.warn(`AINavigation: Tour '${tourName}' not found`)
            return false
        }
        
        this.currentTour = tourName
        
        if(this.isActive && this.aiPlayer)
        {
            this.aiPlayer.setPath(tourData, 0)
            this.aiPlayer.startPath(0)
        }
        
        this.events.trigger('tourChanged', [ tourName, tourData ])
        
        return true
    }

    getAvailableTours()
    {
        return { ...this.availableTours }
    }

    getTourNames()
    {
        return Object.keys(this.availableTours)
    }

    update()
    {
        if(!this.isActive || this.isPaused || this.isTransitioning) return
        
        if(this.aiPlayer)
        {
            this.aiPlayer.updatePrePhysics()
        }
    }

    getStatus()
    {
        return {
            isEnabled: this.isEnabled,
            isActive: this.isActive,
            isPaused: this.isPaused,
            isTransitioning: this.isTransitioning,
            currentTour: this.currentTour,
            availableTours: Object.keys(this.availableTours),
            hasAIPlayer: !!this.aiPlayer,
            aiPlayerStatus: this.aiPlayer ? this.aiPlayer.getStatus() : null,
            narrationStatus: this.narrationSystem ? this.narrationSystem.getStatus() : null
        }
    }

    speak(text, options = {})
    {
        if(!this.narrationSystem) return null
        return this.narrationSystem.narrate(text, options)
    }

    setVoice(voice)
    {
        if(!this.narrationSystem) return false
        return this.narrationSystem.setVoice(voice)
    }

    setSpeechRate(rate)
    {
        if(!this.narrationSystem) return
        this.narrationSystem.setRate(rate)
    }

    setSpeechVolume(volume)
    {
        if(!this.narrationSystem) return
        this.narrationSystem.setVolume(volume)
    }
}
