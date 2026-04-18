import * as THREE from 'three/webgpu'

export const tourPaths = {
    defaultTour: {
        name: 'Default Tour',
        mode: 'once',
        defaultSpeed: 0.8,
        points: [
            {
                name: 'landing',
                position: new THREE.Vector3(0, 4, 0),
                rotation: 0,
                stayDuration: 2,
                speedMultiplier: 1,
                narration: 'Welcome to the portfolio tour! Let me show you around this amazing 3D world.'
            },
            {
                name: 'projects',
                position: new THREE.Vector3(-30, 4, 20),
                rotation: Math.PI / 4,
                stayDuration: 3,
                speedMultiplier: 0.7,
                narration: 'This is the projects area. Here you can explore various creative projects I have worked on.'
            },
            {
                name: 'career',
                position: new THREE.Vector3(-40, 4, -20),
                rotation: -Math.PI / 4,
                stayDuration: 3,
                speedMultiplier: 0.7,
                narration: 'Over here is the career section. Learn about my professional journey and experiences.'
            },
            {
                name: 'lab',
                position: new THREE.Vector3(20, 4, -30),
                rotation: Math.PI / 2,
                stayDuration: 4,
                speedMultiplier: 0.6,
                narration: 'Welcome to the lab! This is where experimental and creative ideas come to life.'
            },
            {
                name: 'social',
                position: new THREE.Vector3(40, 4, 10),
                rotation: -Math.PI / 2,
                stayDuration: 2,
                speedMultiplier: 0.8,
                narration: 'This is the social area. Connect with me through various social platforms.'
            }
        ]
    },

    quickTour: {
        name: 'Quick Tour',
        mode: 'loop',
        defaultSpeed: 1.2,
        loopDelay: 5,
        points: [
            {
                name: 'center',
                position: new THREE.Vector3(0, 4, 0),
                rotation: 0,
                stayDuration: 1,
                narration: 'Starting the quick tour...'
            },
            {
                name: 'east',
                position: new THREE.Vector3(25, 4, 0),
                rotation: 0,
                stayDuration: 0,
                narration: null
            },
            {
                name: 'south',
                position: new THREE.Vector3(0, 4, -25),
                rotation: -Math.PI / 2,
                stayDuration: 0,
                narration: null
            },
            {
                name: 'west',
                position: new THREE.Vector3(-25, 4, 0),
                rotation: Math.PI,
                stayDuration: 0,
                narration: null
            },
            {
                name: 'north',
                position: new THREE.Vector3(0, 4, 25),
                rotation: Math.PI / 2,
                stayDuration: 0,
                narration: null
            }
        ]
    },

    labExploration: {
        name: 'Lab Exploration',
        mode: 'once',
        defaultSpeed: 0.6,
        points: [
            {
                name: 'lab_entrance',
                position: new THREE.Vector3(15, 4, -25),
                rotation: Math.PI / 2,
                stayDuration: 2,
                narration: 'Let me take you on a detailed exploration of the lab area.'
            },
            {
                name: 'lab_center',
                position: new THREE.Vector3(20, 4, -30),
                rotation: Math.PI / 4,
                stayDuration: 3,
                narration: 'The lab is filled with interesting experiments and creative projects.'
            },
            {
                name: 'lab_experiment_1',
                position: new THREE.Vector3(25, 4, -35),
                rotation: 0,
                stayDuration: 2,
                narration: 'Here you can see some of the interactive elements I have created.'
            },
            {
                name: 'lab_exit',
                position: new THREE.Vector3(15, 4, -25),
                rotation: -Math.PI / 2,
                stayDuration: 1,
                narration: 'That concludes our lab exploration. Feel free to explore more on your own!'
            }
        ]
    }
}

export const getPathByName = (name) =>
{
    return tourPaths[name] || null
}

export const getAllPathNames = () =>
{
    return Object.keys(tourPaths)
}

export const createPathFromData = (pathData) =>
{
    if(!pathData) return null
    
    return {
        name: pathData.name,
        mode: pathData.mode || 'once',
        defaultSpeed: pathData.defaultSpeed || 1,
        loopDelay: pathData.loopDelay || 0,
        points: pathData.points.map(p => ({
            name: p.name,
            position: p.position.clone ? p.position.clone() : new THREE.Vector3(p.position.x, p.position.y, p.position.z),
            rotation: p.rotation || 0,
            stayDuration: p.stayDuration || 0,
            speedMultiplier: p.speedMultiplier || 1,
            narration: p.narration,
            reachThreshold: p.reachThreshold || 5
        }))
    }
}
