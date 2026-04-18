import { Events } from '../Events.js'
import { clamp, smallestAngle } from '../utilities/maths.js'

export class DrivingController
{
    static STATE_CRUISE = 'cruise'
    static STATE_STEERING = 'steering'
    static STATE_BRAKING = 'braking'
    static STATE_WAITING = 'waiting'
    static STATE_STOPPED = 'stopped'

    constructor(options = {})
    {
        this.events = new Events()
        
        this.state = DrivingController.STATE_STOPPED
        
        this.targetSpeed = options.targetSpeed ?? 0.5
        this.maxSpeed = options.maxSpeed ?? 1
        this.minSpeed = options.minSpeed ?? 0
        
        this.maxSteeringAngle = options.maxSteeringAngle ?? 1
        this.steeringSensitivity = options.steeringSensitivity ?? 2
        
        this.speedPID = {
            kp: options.speedKp ?? 0.5,
            ki: options.speedKi ?? 0.01,
            kd: options.speedKd ?? 0.1,
            integral: 0,
            previousError: 0
        }
        
        this.steeringPID = {
            kp: options.steeringKp ?? 1.5,
            ki: options.steeringKi ?? 0.01,
            kd: options.steeringKd ?? 0.05,
            integral: 0,
            previousError: 0
        }
        
        this.output = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 0
        }
        
        this.targetYaw = 0
        this.currentYaw = 0
        this.currentSpeed = 0
        
        this.smoothAcceleration = 0
        this.smoothSteering = 0
        this.accelerationSmoothing = options.accelerationSmoothing ?? 0.95
        this.steeringSmoothing = options.steeringSmoothing ?? 0.9
    }

    reset()
    {
        this.output = {
            accelerating: 0,
            steering: 0,
            boosting: 0,
            braking: 0
        }
        
        this.speedPID.integral = 0
        this.speedPID.previousError = 0
        
        this.steeringPID.integral = 0
        this.steeringPID.previousError = 0
        
        this.smoothAcceleration = 0
        this.smoothSteering = 0
        this.state = DrivingController.STATE_STOPPED
        
        this.events.trigger('reset', [])
    }

    setState(newState)
    {
        if(this.state === newState) return
        
        const oldState = this.state
        this.state = newState
        
        this.events.trigger('stateChange', [ newState, oldState ])
    }

    updatePID(pid, error, deltaTime = 0.016)
    {
        pid.integral += error * deltaTime
        pid.integral = clamp(pid.integral, -1, 1)
        
        const derivative = (error - pid.previousError) / deltaTime
        const output = pid.kp * error + pid.ki * pid.integral + pid.kd * derivative
        
        pid.previousError = error
        
        return output
    }

    update(currentYaw, currentSpeed, targetYaw, targetSpeed, deltaTime = 0.016)
    {
        this.currentYaw = currentYaw
        this.currentSpeed = currentSpeed
        this.targetYaw = targetYaw
        this.targetSpeed = targetSpeed
        
        let accelerating = 0
        let steering = 0
        let boosting = 0
        let braking = 0
        
        const yawError = smallestAngle(currentYaw, targetYaw)
        const speedError = targetSpeed - currentSpeed
        
        const speedOutput = this.updatePID(this.speedPID, speedError, deltaTime)
        const steeringOutput = this.updatePID(this.steeringPID, yawError, deltaTime)
        
        if(speedOutput > 0.05)
        {
            accelerating = clamp(speedOutput, 0, 1)
            braking = 0
        }
        else if(speedOutput < -0.1)
        {
            braking = clamp(-speedOutput * 2, 0, 1)
            accelerating = 0
        }
        else
        {
            accelerating = 0
            braking = 0
        }
        
        steering = clamp(steeringOutput, -this.maxSteeringAngle, this.maxSteeringAngle)
        
        if(targetSpeed > 0.8 && accelerating > 0.8)
        {
            boosting = 1
        }
        
        if(braking > 0.5)
        {
            this.setState(DrivingController.STATE_BRAKING)
        }
        else if(Math.abs(steering) > 0.5)
        {
            this.setState(DrivingController.STATE_STEERING)
        }
        else if(targetSpeed < 0.1)
        {
            this.setState(DrivingController.STATE_WAITING)
        }
        else if(this.state !== DrivingController.STATE_CRUISE && this.state !== DrivingController.STATE_STOPPED)
        {
            this.setState(DrivingController.STATE_CRUISE)
        }
        
        this.smoothAcceleration = this.smoothAcceleration * this.accelerationSmoothing + accelerating * (1 - this.accelerationSmoothing)
        this.smoothSteering = this.smoothSteering * this.steeringSmoothing + steering * (1 - this.steeringSmoothing)
        
        this.output = {
            accelerating: accelerating,
            steering: steering,
            boosting: boosting,
            braking: braking,
            smoothAccelerating: this.smoothAcceleration,
            smoothSteering: this.smoothSteering
        }
        
        return this.output
    }

    setTargetSpeed(speed)
    {
        this.targetSpeed = clamp(speed, this.minSpeed, this.maxSpeed)
        this.events.trigger('targetSpeedChange', [ this.targetSpeed ])
    }

    setMaxSpeed(maxSpeed)
    {
        this.maxSpeed = maxSpeed
        this.targetSpeed = Math.min(this.targetSpeed, this.maxSpeed)
    }

    setPIDParams(type, kp, ki, kd)
    {
        const pid = type === 'speed' ? this.speedPID : this.steeringPID
        
        if(kp !== undefined) pid.kp = kp
        if(ki !== undefined) pid.ki = ki
        if(kd !== undefined) pid.kd = kd
        
        pid.integral = 0
        pid.previousError = 0
    }

    getOutput()
    {
        return { ...this.output }
    }

    getStatus()
    {
        return {
            state: this.state,
            targetSpeed: this.targetSpeed,
            targetYaw: this.targetYaw,
            currentSpeed: this.currentSpeed,
            currentYaw: this.currentYaw,
            output: { ...this.output },
            speedPID: { ...this.speedPID },
            steeringPID: { ...this.steeringPID }
        }
    }
}
