import { Events } from '../Events.js'
import { Game } from '../Game.js'
import { NarrationSystem } from './NarrationSystem.js'
import { Path } from './Path.js'
import { DrivingController } from './DrivingController.js'
import { PathFollower } from './PathFollower.js'
import { tourPaths, getPathByName, createPathFromData } from '../../data/tourPaths.js'
import gsap from 'gsap'
import * as THREE from 'three/webgpu'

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
        
        this.narrationSystem = null
        this.drivingController = null
        this.pathFollower = null
        
        this.currentPath = null
        this.currentTour = null
        this.availableTours = {}
        
        this.isTransitioning = false
        
        this.tickerBinding = null
        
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
        if(this.drivingController) return
        
        this.narrationSystem = new NarrationSystem()
        
        this.drivingController = new DrivingController({
            maxSpeed: 0.7,
            speedKp: 0.6,
            speedKi: 0.02,
            speedKd: 0.05,
            steeringKp: 2.0,
            steeringKi: 0.01,
            steeringKd: 0.02
        })
        
        this.pathFollower = new PathFollower({
            lookaheadDistance: 15,
            arrivalThreshold: 4
        })
        
        this.setupPathFollowerEvents()
        
        this.events.trigger('initialized', [])
    }

    setupPathFollowerEvents()
    {
        this.pathFollower.events.on('pathSet', (path, startIndex) =>
        {
            this.events.trigger('pathSet', [ path, startIndex ])
        })

        this.pathFollower.events.on('start', (startIndex) =>
        {
            this.events.trigger('pathStart', [ startIndex ])
        })

        this.pathFollower.events.on('pointReached', (point, index) =>
        {
            if(point.narration && this.narrationSystem)
            {
                this.narrationSystem.narratePoint(point)
            }
            
            this.events.trigger('pointReached', [ point, index, this.currentTour ])
        })

        this.pathFollower.events.on('pathComplete', (lastPoint) =>
        {
            this.events.trigger('tourComplete', [ this.currentTour, lastPoint ])
            
            const tourData = getPathByName(this.currentTour)
            if(tourData && tourData.mode === 'loop')
            {
                if(this.narrationSystem)
                {
                    this.narrationSystem.narrate('Tour completed. Starting again...', {
                        priority: 'normal'
                    })
                }
            }
            else
            {
                if(this.narrationSystem)
                {
                    this.narrationSystem.narrate('Tour completed. Thank you for visiting!', {
                        priority: 'normal'
                    })
                }
                
                this.stopTour({ transition: true, silent: false })
            }
        })

        this.pathFollower.events.on('waitStart', (point, duration) =>
        {
            this.events.trigger('waitStart', [ point, duration ])
        })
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
        
        if(this.isTransitioning || this.isActive)
        {
            console.warn('AINavigation: Already active or transitioning')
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
        
        this.currentPath = new Path({
            name: tourData.name,
            mode: tourData.mode || Path.MODE_ONCE,
            defaultSpeed: tourData.defaultSpeed || 0.7,
            loopDelay: tourData.loopDelay || 0,
            points: tourData.points
        })
        
        this.pathFollower.setPath(this.currentPath, 0)
        this.pathFollower.start(0)
        
        this.currentTour = tourName
        this.isActive = true
        this.isTransitioning = false
        
        this.events.trigger('tourStarted', [ tourName, tourData ])
        
        return true
    }

    async transitionToAIMode(options = {})
    {
        return new Promise((resolve) =>
        {
            this.game.player.honk()
            
            if(options.silent !== true && this.narrationSystem)
            {
                this.narrationSystem.narrate('Entering AI navigation mode. Let me show you around!', {
                    priority: 'high'
                })
            }
            
            this.game.player.isAIControlled = true
            this.game.player.aiInput = {
                accelerating: 0,
                steering: 0,
                boosting: 0,
                braking: 0
            }
            
            if(!this.tickerBinding)
            {
                this.tickerBinding = () => this.update()
                this.game.ticker.events.on('tick', this.tickerBinding, 2)
            }
            
            gsap.delayedCall(0.3, () =>
            {
                resolve()
            })
        })
    }

    async transitionToPlayerMode(options = {})
    {
        return new Promise((resolve) =>
        {
            if(options.silent !== true && this.narrationSystem)
            {
                this.narrationSystem.narrate('AI navigation mode disabled. You are now in control.', {
                    priority: 'high'
                })
            }
            
            gsap.delayedCall(0.5, () =>
            {
                this.game.player.isAIControlled = false
                this.game.player.aiInput = {
                    accelerating: 0,
                    steering: 0,
                    boosting: 0,
                    braking: 0
                }
                
                this.game.player.accelerating = 0
                this.game.player.steering = 0
                this.game.player.boosting = 0
                this.game.player.braking = 0
                
                if(this.tickerBinding)
                {
                    this.game.ticker.events.off('tick', this.tickerBinding)
                    this.tickerBinding = null
                }
                
                this.isActive = false
                this.isTransitioning = false
                
                resolve()
            })
        })
    }

    stopTour(options = {})
    {
        if(!this.isActive) return
        
        this.isTransitioning = true
        
        this.pathFollower.stop()
        
        if(this.narrationSystem)
        {
            this.narrationSystem.stopAll()
        }
        
        if(options.transition !== false)
        {
            this.transitionToPlayerMode(options)
        }
        else
        {
            this.game.player.isAIControlled = false
            this.game.player.aiInput = {
                accelerating: 0,
                steering: 0,
                boosting: 0,
                braking: 0
            }
            
            if(this.tickerBinding)
            {
                this.game.ticker.events.off('tick', this.tickerBinding)
                this.tickerBinding = null
            }
            
            this.isActive = false
            this.isTransitioning = false
        }
        
        this.currentPath = null
        this.currentTour = null
        
        this.events.trigger('tourStopped', [])
    }

    pause()
    {
        if(!this.isActive || this.isPaused) return false
        
        this.isPaused = true
        
        if(this.pathFollower)
        {
            this.pathFollower.pause()
        }
        
        if(this.narrationSystem)
        {
            this.narrationSystem.pause()
        }
        
        this.game.player.aiInput = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 1
        }
        
        this.events.trigger('paused', [])
        return true
    }

    resume()
    {
        if(!this.isActive || !this.isPaused) return false
        
        this.isPaused = false
        
        if(this.pathFollower)
        {
            this.pathFollower.resume()
        }
        
        if(this.narrationSystem)
        {
            this.narrationSystem.resume()
        }
        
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

    update()
    {
        if(!this.isActive || this.isPaused || this.isTransitioning)
        {
            return
        }
        
        if(!this.pathFollower || !this.drivingController)
        {
            return
        }
        
        const currentPosition2 = new THREE.Vector2(
            this.game.player.position.x,
            this.game.player.position.z
        )
        const currentYaw = this.game.player.rotationY
        const currentSpeed = this.game.physicalVehicle.xzSpeed
        
        const pathStatus = this.pathFollower.update(
            currentPosition2,
            currentYaw,
            currentSpeed,
            this.game.ticker.delta
        )
        
        if(!pathStatus.isFollowing)
        {
            this.game.player.aiInput = {
                accelerating: 0,
                steering: 0,
                boosting: 0,
                braking: 1
            }
            return
        }
        
        if(pathStatus.isWaiting)
        {
            this.game.player.aiInput = {
                accelerating: 0,
                steering: 0,
                boosting: 0,
                braking: 1
            }
            this.events.trigger('waiting', [ pathStatus.waitRemaining ])
            return
        }
        
        const controllerOutput = this.drivingController.update(
            currentYaw,
            currentSpeed / 100,
            pathStatus.targetYaw,
            pathStatus.targetSpeed,
            this.game.ticker.delta
        )
        
        this.game.player.aiInput = {
            accelerating: controllerOutput.accelerating,
            steering: controllerOutput.steering,
            boosting: controllerOutput.boosting,
            braking: controllerOutput.braking
        }
    }

    getAvailableTours()
    {
        return { ...this.availableTours }
    }

    getTourNames()
    {
        return Object.keys(this.availableTours)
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
