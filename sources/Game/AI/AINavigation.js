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
        
        this.avoidanceState = 'NORMAL'
        this.avoidanceTimer = 0
        this.avoidanceDirection = 1
        this.lastAvoidanceTime = 0
        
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

    setupVehicleEvents()
    {
        if(!this.game.physicalVehicle) return
        
        this.game.physicalVehicle.events.on('stuck', () =>
        {
            if(!this.isActive || this.isPaused || this.isTransitioning) return
            
            if(this.avoidanceState !== 'NORMAL') return
            
            const now = this.game.ticker.elapsed
            if(now - this.lastAvoidanceTime < 5) return
            
            console.log('AINavigation: Vehicle is stuck! Starting obstacle avoidance...')
            
            if(this.narrationSystem)
            {
                this.narrationSystem.narrate('Hmm, it seems I am stuck. Let me try to get around this obstacle.', {
                    priority: 'high'
                })
            }
            
            this.startObstacleAvoidance()
        })
        
        this.game.physicalVehicle.events.on('unstuck', () =>
        {
            console.log('AINavigation: Vehicle is unstuck!')
        })
    }

    startObstacleAvoidance()
    {
        if(this.avoidanceState !== 'NORMAL') return
        
        this.lastAvoidanceTime = this.game.ticker.elapsed
        
        this.avoidanceDirection = Math.random() > 0.5 ? 1 : -1
        
        this.avoidanceState = 'REVERSE'
        this.avoidanceTimer = 1.5
        
        this.events.trigger('obstacleAvoidanceStart', [])
    }

    updateObstacleAvoidance(deltaTime)
    {
        if(this.avoidanceState === 'NORMAL') return null
        
        this.avoidanceTimer -= deltaTime
        
        console.log('AINavigation: Obstacle avoidance - state:', this.avoidanceState, 'timer:', this.avoidanceTimer)
        
        switch(this.avoidanceState)
        {
            case 'REVERSE':
                if(this.avoidanceTimer <= 0)
                {
                    this.avoidanceState = 'TURN'
                    this.avoidanceTimer = 1.0
                }
                return {
                    accelerating: -0.6,
                    steering: -this.avoidanceDirection * 0.5,
                    boosting: 0,
                    braking: 0
                }
                
            case 'TURN':
                if(this.avoidanceTimer <= 0)
                {
                    this.avoidanceState = 'FORWARD'
                    this.avoidanceTimer = 2.0
                }
                return {
                    accelerating: 0.5,
                    steering: this.avoidanceDirection * 0.8,
                    boosting: 0,
                    braking: 0
                }
                
            case 'FORWARD':
                if(this.avoidanceTimer <= 0)
                {
                    this.avoidanceState = 'NORMAL'
                    this.drivingController.reset()
                    this.events.trigger('obstacleAvoidanceComplete', [])
                    console.log('AINavigation: Obstacle avoidance complete, resuming normal navigation')
                    return null
                }
                return {
                    accelerating: 0.6,
                    steering: this.avoidanceDirection * 0.3,
                    boosting: 0,
                    braking: 0
                }
        }
        
        return null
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
        this.setupVehicleEvents()
        
        this.avoidanceState = 'NORMAL'
        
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
        
        const currentPosition = this.game.player.position.clone()
        const currentRotation = this.game.player.rotationY
        
        const startPoint = {
            name: 'start',
            position: currentPosition.clone(),
            rotation: currentRotation,
            stayDuration: 0,
            speedMultiplier: 1,
            reachThreshold: 2
        }
        
        console.log('AINavigation: Respawns available:', Array.from(this.game.respawns.items.keys()))
        
        const adjustedPoints = tourData.points.map((p, index) => {
            let position = p.position
            let rotation = p.rotation
            
            const respawnName = p.name.toLowerCase()
            const respawn = this.game.respawns.getByName(respawnName)
            
            if(respawn)
            {
                console.log(`AINavigation: Using respawn position for '${p.name}':`, respawn.position.x, respawn.position.z)
                position = respawn.position.clone()
                rotation = respawn.rotation
            }
            else
            {
                console.warn(`AINavigation: Respawn '${respawnName}' not found, using hardcoded position`)
            }
            
            return {
                ...p,
                position: position,
                rotation: rotation,
                reachThreshold: p.reachThreshold ?? 3
            }
        })
        
        const finalPoints = [startPoint, ...adjustedPoints]
        
        this.currentPath = new Path({
            name: tourData.name,
            mode: tourData.mode || Path.MODE_ONCE,
            defaultSpeed: tourData.defaultSpeed || 0.7,
            loopDelay: tourData.loopDelay || 0,
            points: finalPoints
        })
        
        console.log('AINavigation: Starting tour with', finalPoints.length, 'points')
        console.log('AINavigation: Current position:', currentPosition.x, currentPosition.y, currentPosition.z)
        console.log('AINavigation: First target (after start):', finalPoints[1]?.name, finalPoints[1]?.position?.x, finalPoints[1]?.position?.z)
        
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
                this.game.ticker.events.on('tick', this.tickerBinding, 0)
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
        
        const avoidanceOutput = this.updateObstacleAvoidance(this.game.ticker.delta)
        
        if(avoidanceOutput)
        {
            console.log('AINavigation: Using avoidance output:', JSON.stringify(avoidanceOutput))
            this.game.player.aiInput = {
                accelerating: avoidanceOutput.accelerating,
                steering: avoidanceOutput.steering,
                boosting: avoidanceOutput.boosting,
                braking: avoidanceOutput.braking
            }
            return
        }
        
        console.log('AINavigation.update:')
        console.log('  - Position:', currentPosition2.x, currentPosition2.y)
        console.log('  - Speed:', currentSpeed)
        console.log('  - isAIControlled:', this.game.player.isAIControlled)
        
        const pathStatus = this.pathFollower.update(
            currentPosition2,
            currentYaw,
            currentSpeed,
            this.game.ticker.delta
        )
        
        console.log('  - isFollowing:', pathStatus.isFollowing)
        console.log('  - targetYaw:', pathStatus.targetYaw)
        console.log('  - targetSpeed:', pathStatus.targetSpeed)
        console.log('  - currentPointIndex:', this.pathFollower.currentPointIndex)
        console.log('  - nextPointIndex:', this.pathFollower.nextPointIndex)
        
        if(!pathStatus.isFollowing)
        {
            console.log('  - Not following, braking')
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
            console.log('  - Waiting, braking')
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
        
        console.log('  - controllerOutput:', JSON.stringify(controllerOutput))
        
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
