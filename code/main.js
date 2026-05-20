// ============================================================
//  VR Basketball Experience — Final Project
//  Virtual Reality Technology / 16:332:571:01
//  Francisco Galvez - jg2347 & Kelvin Ihezue - ki120
// ============================================================

import * as THREE from "three";
import { VRButton } from "three/addons/webxr/VRButton.js";
import { XRControllerModelFactory } from "three/addons/webxr/XRControllerModelFactory.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as CANNON from "cannon-es";

// ============================================================
//  Globla Variables
// ============================================================

let visualScene;
let mainCamera;
let renderer;
let playerRig;

let physicsWorld;
let matBall;
let matFloor;

let grabbedObject     = null;
let grabbedBody       = null;
let grabbedController = null;

const lastControllerPosition = new THREE.Vector3();
const controllerVelocity     = new THREE.Vector3();

let controller1;
let controller2;
let controllerGrip1;
let controllerGrip2;

let hoop;
let score = 0;

// Score panel (HUD)
let scoreCanvas;
let scoreContext;
let scoreTexture;
let scorePanel;

// Instructions panel (HUD)
let instructionCanvas;
let instructionContext;
let instructionTexture;
let instructionPanel;

// ============================================================
//  OBJECTS & DEBUG
// ============================================================

// Each entry: { mesh, body, type, mass, scored, startPosition }
const objects = [];

let debugEnabled = false;
const debugMeshes     = [];
const ballDebugMeshes = [];

// ============================================================
//  TELEPORTATION
// ============================================================

const teleportMarkers   = [];
const teleportPositions = [
    new THREE.Vector3(-4, 0,  1.5),
    new THREE.Vector3( 0.7, 0, 3.5),
    new THREE.Vector3( 5, 0,  1.5),
];

// ============================================================
//  SHARED UTILITIES
// ============================================================

const raycaster  = new THREE.Raycaster();
const tempMatrix = new THREE.Matrix4();
const gltfLoader = new GLTFLoader();

init();
animate();

// ============================================================
//  INITIALIZATION
// ============================================================

function init() {
    // Scene 
    visualScene = new THREE.Scene();
    visualScene.background = new THREE.Color(0x87ceeb);

    // Lighting
    const sunLight = new THREE.DirectionalLight(0xffffff, 2);
    sunLight.position.set(5, 10, 5);
    visualScene.add(sunLight);

    const ambientLight = new THREE.HemisphereLight(0xffffff, 0x444444, 1.5);
    visualScene.add(ambientLight);

    // Camera & Player Rig 
    mainCamera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 100);
    mainCamera.position.set(0, 1.6, 0);

    playerRig = new THREE.Group();
    //playerRig.position.set(0.5, 0, -0.5); // Under the hoop
    playerRig.position.copy(teleportPositions[1]);
    playerRig.add(mainCamera);
    visualScene.add(playerRig);

    // Renderer 
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.xr.enabled = true;

    document.body.appendChild(renderer.domElement);
    document.body.appendChild(VRButton.createButton(renderer));

    // Physics World 
    physicsWorld = new CANNON.World();
    physicsWorld.gravity.set(0, -9.82, 0);

    matBall  = new CANNON.Material("ball");
    matFloor = new CANNON.Material("floor");

    const ballFloorContact = new CANNON.ContactMaterial(matBall, matFloor, {
        friction:    0.3,
        restitution: 0.6,
    });
    physicsWorld.addContactMaterial(ballFloorContact);

    // World Objects 
    createFloor();
    createCourtModel(new THREE.Vector3(0, -0.2, 0));
    createTeleportPoints();
    createBasketballModel(new THREE.Vector3(0.0, 1.2, 2.6));
    createBowlingModel(new THREE.Vector3(0.6, 1.2, 2.6));
    createFootballModel(new THREE.Vector3(1.2, 1.2, 2.6));
    createHoopModel(new THREE.Vector3(0.4, 3, -1.5));

    // HUD 
    createScorePanel();
    createInstructionPanel();

    // Controllers 
    controller1 = renderer.xr.getController(0);
    controller2 = renderer.xr.getController(1);

    addControllerRay(controller1);
    addControllerRay(controller2);

    controller1.addEventListener("selectstart",  onSelectStart);
    controller2.addEventListener("selectstart",  onSelectStart);
    controller1.addEventListener("selectend",    onSelectEnd);
    controller2.addEventListener("selectend",    onSelectEnd);
    controller1.addEventListener("squeezestart", onSqueezeStart);
    controller2.addEventListener("squeezestart", onSqueezeStart);

    playerRig.add(controller1);
    playerRig.add(controller2);

    const controllerModelFactory = new XRControllerModelFactory();

    controllerGrip1 = renderer.xr.getControllerGrip(0);
    controllerGrip1.add(controllerModelFactory.createControllerModel(controllerGrip1));
    playerRig.add(controllerGrip1);

    controllerGrip2 = renderer.xr.getControllerGrip(1);
    controllerGrip2.add(controllerModelFactory.createControllerModel(controllerGrip2));
    playerRig.add(controllerGrip2);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize",  onWindowResize);
}

// ============================================================
//  KEYBOARD INPUT
// ============================================================

function onKeyDown(event) {
    switch (event.key.toLowerCase()) {
        case "d":
            // Toggle physics debug visualization
            debugEnabled = !debugEnabled;
            debugMeshes.forEach((mesh) => { mesh.visible = debugEnabled; });
            if (hoop) hoop.visible = debugEnabled;
            console.log("Debug:", debugEnabled);
            break;

        case "r":
            // Reset all balls to their start positions
            resetBalls();
            break;
    }
}

// ============================================================
//  ANIMATION LOOP
// ============================================================

function animate() {
    const clock = new THREE.Clock();

    renderer.setAnimationLoop(() => {
        const dt = clock.getDelta();

        // Step the physics simulation
        physicsWorld.step(1 / 60, dt, 3);

        // Keep grabbed object attached to controller
        updateGrabbedObject();

        // Sync Three.js meshes with Cannon-ES bodies
        objects.forEach((obj) => {
            if (obj.mesh !== grabbedObject) {
                obj.mesh.position.copy(obj.body.position);
                obj.mesh.quaternion.copy(obj.body.quaternion);
            }
        });

        // Sync debug wireframes
        ballDebugMeshes.forEach((debugObj) => {
            debugObj.mesh.position.copy(debugObj.body.position);
            debugObj.mesh.quaternion.copy(debugObj.body.quaternion);
        });

        checkScore();

        renderer.render(visualScene, mainCamera);
    });
}

// ============================================================
//  WINDOW RESIZE
// ============================================================

function onWindowResize() {
    mainCamera.aspect = window.innerWidth / window.innerHeight;
    mainCamera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

// ============================================================
//  FLOOR PHYSICS
// ============================================================

function createFloor() {
    const floorBody = new CANNON.Body({
        mass:     0,
        shape:    new CANNON.Plane(),
        material: matFloor,
    });

    floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    physicsWorld.addBody(floorBody);
}

// ============================================================
//  TELEPORTATION
// ============================================================

function createTeleportPoints() {
    teleportPositions.forEach((pos, i) => {
        const marker = new THREE.Mesh(
            new THREE.CircleGeometry(0.6, 32),
            new THREE.MeshBasicMaterial({
                color:       0x00ffff,
                transparent: true,
                opacity:     0.5,
                side:        THREE.DoubleSide,
            })
        );

        marker.rotation.x = -Math.PI / 2;
        marker.position.set(pos.x, 0.03, pos.z);
        marker.name = "teleport_" + i;

        visualScene.add(marker);
        teleportMarkers.push(marker);
    });
}

function onSqueezeStart(event) {
    console.log("SQUEEZE PRESSED");

    const controller = event.target;

    tempMatrix.identity().extractRotation(controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

    // Cast ray against the floor plane (y = 0)
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint   = new THREE.Vector3();
    const hit        = raycaster.ray.intersectPlane(floorPlane, hitPoint);

    if (!hit) {
        console.log("Ray did not hit floor");
        return;
    }

    console.log("Ray hit floor at:", hitPoint);

    // Reset all marker colors, then highlight + teleport if close enough
    teleportMarkers.forEach((marker) => { marker.material.color.set(0x00ffff); });

    teleportMarkers.forEach((marker) => {
        const dist = new THREE.Vector2(hitPoint.x, hitPoint.z)
            .distanceTo(new THREE.Vector2(marker.position.x, marker.position.z));

        if (dist < 2) {
            console.log("Teleport to:", marker.name);
            marker.material.color.set(0xffff00);
            playerRig.position.set(marker.position.x, 0, marker.position.z);
        }
    });
}

// ============================================================
//  GRABBING & THROWING
// ============================================================

function onSelectStart(event) {
    const controller = event.target;

    tempMatrix.identity().extractRotation(controller.matrixWorld);
    raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
    raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);

    const meshes     = objects.map((obj) => obj.mesh);
    const intersects = raycaster.intersectObjects(meshes, true);

    if (intersects.length === 0 || grabbedObject) return;

    // Find the top-level object that contains the hit mesh
    const hitMesh     = intersects[0].object;
    const selectedObj = objects.find((obj) => {
        let found = false;
        obj.mesh.traverse((child) => { if (child === hitMesh) found = true; });
        return found;
    });

    if (!selectedObj) return;

    console.log("Grabbed:", selectedObj.type);

    selectedObj.scored = false;
    grabbedObject      = selectedObj.mesh;
    grabbedBody        = selectedObj.body;
    grabbedController  = controller;

    // Snap to a fixed hold position in front of the controller
    const holdPosition = new THREE.Vector3(0, 0, -0.5);
    controller.localToWorld(holdPosition);
    lastControllerPosition.copy(holdPosition);

    // Temporarily make the body kinematic (mass = 0)
    grabbedBody.mass = 0;
    grabbedBody.updateMassProperties();
    grabbedBody.velocity.set(0, 0, 0);
    grabbedBody.angularVelocity.set(0, 0, 0);
}

function updateGrabbedObject() {
    if (!grabbedObject || !grabbedBody || !grabbedController) return;

    const holdPosition = new THREE.Vector3(0, 0, -0.5);
    grabbedController.localToWorld(holdPosition);

    // Track controller velocity for throw calculation
    controllerVelocity.subVectors(holdPosition, lastControllerPosition);
    lastControllerPosition.copy(holdPosition);

    // Move mesh and physics body together
    grabbedObject.position.copy(holdPosition);
    grabbedBody.position.set(holdPosition.x, holdPosition.y, holdPosition.z);
    grabbedBody.velocity.set(0, 0, 0);
    grabbedBody.angularVelocity.set(0, 0, 0);
}

function onSelectEnd(event) {
    if (!grabbedObject || !grabbedBody) return;

    console.log("Released!");

    // Restore original mass so physics resumes
    const objData    = objects.find((obj) => obj.body === grabbedBody);
    grabbedBody.mass = objData ? objData.mass : 1;
    grabbedBody.updateMassProperties();

    // Apply throw velocity: controller swing + forward direction boost
    const throwStrength  = 10;
    const forwardBoost   = 7;
    const upwardBoost    = 4;

    const direction = new THREE.Vector3();
    grabbedController.getWorldDirection(direction);
    direction.multiplyScalar(-1);

    grabbedBody.velocity.set(
        controllerVelocity.x * throwStrength + direction.x * forwardBoost,
        controllerVelocity.y * throwStrength + upwardBoost,
        controllerVelocity.z * throwStrength + direction.z * forwardBoost
    );

    grabbedObject     = null;
    grabbedBody       = null;
    grabbedController = null;
}

// ============================================================
//  SCORING
// ============================================================

function checkScore() {
    if (!hoop) return;

    objects.forEach((obj) => {
        if (obj.scored) return;

        const distance = obj.mesh.position.distanceTo(hoop.position);

        if (distance < 0.35) {
            console.log("SCORE!!!");
            obj.scored = true;
            score++;
            updateScorePanel();
            console.log("Score:", score);

            // Return ball to its start position after a short delay
            setTimeout(() => {
                obj.body.position.set(
                    obj.startPosition.x,
                    obj.startPosition.y,
                    obj.startPosition.z
                );
                obj.body.velocity.set(0, 0, 0);
                obj.body.angularVelocity.set(0, 0, 0);
                obj.mesh.position.copy(obj.startPosition);
            }, 2500);
        }
    });
}

function resetBalls() {
    objects.forEach((obj) => {
        obj.body.position.set(
            obj.startPosition.x,
            obj.startPosition.y,
            obj.startPosition.z
        );
        obj.body.velocity.set(0, 0, 0);
        obj.body.angularVelocity.set(0, 0, 0);
        obj.mesh.position.copy(obj.startPosition);
        obj.scored = false;
    });

    console.log("Balls reset");
}

// ============================================================
//  CONTROLLER RAY
// ============================================================

function addControllerRay(controller) {
    const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0,  0),
        new THREE.Vector3(0, 0, -5),
    ]);

    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffffff }));
    line.name  = "controller_ray";
    controller.add(line);
}

// ============================================================
//  MODEL LOADERS
// ============================================================

function createBasketballModel(position) {
    const radius = 0.18;
    const mass   = 1;

    gltfLoader.load("/models/basketball_custom.glb", (gltf) => {
        const mesh = gltf.scene;
        mesh.scale.set(0.25, 0.25, 0.25);
        mesh.position.copy(position);
        visualScene.add(mesh);

        const body = new CANNON.Body({
            mass,
            shape:    new CANNON.Sphere(radius),
            position: new CANNON.Vec3(position.x, position.y, position.z),
            material: matBall,
        });
        physicsWorld.addBody(body);

        addBallDebugMesh(new THREE.SphereGeometry(0.26, 16, 16), body);

        objects.push({
            mesh, body,
            type: "basketball",
            mass,
            scored: false,
            startPosition: position.clone(),
        });
    });
}

function createBowlingModel(position) {
    const radius = 0.18;
    const mass   = 8;

    gltfLoader.load("/models/bowling_ball.glb", (gltf) => {
        const mesh = gltf.scene;
        mesh.scale.set(1.2, 1.2, 1.2);
        mesh.position.copy(position);
        visualScene.add(mesh);

        const body = new CANNON.Body({
            mass,
            shape:    new CANNON.Sphere(radius),
            position: new CANNON.Vec3(position.x, position.y, position.z),
            material: matBall,
        });
        physicsWorld.addBody(body);

        addBallDebugMesh(new THREE.SphereGeometry(0.15, 16, 16), body);

        objects.push({
            mesh, body,
            type: "bowling_ball",
            mass: 5000,
            scored: false,
            startPosition: position.clone(),
        });
    });
}

function createFootballModel(position) {
    const mass = 2;

    gltfLoader.load("/models/wilson_football.glb", (gltf) => {
        const mesh = gltf.scene;
        mesh.scale.set(0.035, 0.035, 0.035);
        mesh.position.copy(position);
        visualScene.add(mesh);

        const body = new CANNON.Body({ mass, material: matBall });
        body.addShape(new CANNON.Box(new CANNON.Vec3(0.28, 0.12, 0.12)));
        body.position.set(position.x, position.y, position.z);
        body.angularDamping = 0.15;
        body.linearDamping  = 0.02;
        physicsWorld.addBody(body);

        addBallDebugMesh(new THREE.BoxGeometry(0.56, 0.24, 0.24), body);

        objects.push({
            mesh, body,
            type: "football",
            mass,
            scored: false,
            startPosition: position.clone(),
        });
    });
}

function createCourtModel(position) {
    gltfLoader.load("/models/basketball_court.glb", (gltf) => {
        const court = gltf.scene;
        court.scale.set(0.1, 0.1, 0.1);
        court.position.copy(position);
        visualScene.add(court);
    });
}

// ============================================================
//  HOOP & COLLIDERS
// ============================================================

function createHoopModel(position) {
    gltfLoader.load("/models/basketball_hoop.glb", (gltf) => {
        const mesh = gltf.scene;
        mesh.scale.set(0.5, 0.5, 0.5);
        mesh.position.copy(position);
        visualScene.add(mesh);

        createHoopColliders(position);

        // Invisible scoring trigger zone at the center of the rim
        const scoreRing = new THREE.Mesh(
            new THREE.CircleGeometry(0.3, 32),
            new THREE.MeshBasicMaterial({
                color: 0xff0000,
                transparent: true,
                opacity: 0.35,
                side: THREE.DoubleSide,
            })
        );

        scoreRing.rotation.x = Math.PI / 2;
        scoreRing.position.set(position.x + 0.1, position.y - 0.9, position.z + 1.3);
        scoreRing.visible = debugEnabled;

        hoop = scoreRing;
        visualScene.add(scoreRing);
    });
}

function createHoopColliders(position) {
    const rimY = position.y - 0.3;
    const rimZ = position.z + 1;

    // Backboard 
    const backboardSize = new THREE.Vector3(0.8, 0.5, 0.08);
    const backboardPos  = new THREE.Vector3(position.x + 0.1, rimY + 0.4, rimZ - 0.25);

    const backboardBody = new CANNON.Body({ mass: 0, material: matFloor });
    backboardBody.addShape(new CANNON.Box(
        new CANNON.Vec3(backboardSize.x, backboardSize.y, backboardSize.z)
    ));
    backboardBody.position.set(backboardPos.x, backboardPos.y, backboardPos.z);
    physicsWorld.addBody(backboardBody);
    addStaticDebugBox(backboardPos, backboardSize);

    // Rim segments (front, back, left, right) 
    const rimSegments = [
        { x:  0.4,  z:  0,    sx: 0.02, sz: 0.2  },
        { x: -0.2,  z:  0,    sx: 0.02, sz: 0.2  },
        { x:  0.1,  z:  0.28, sx: 0.2,  sz: 0.02 },
        { x:  0.1,  z: -0.28, sx: 0.2,  sz: 0.02 },
    ];

    rimSegments.forEach((seg) => {
        const rimSize = new THREE.Vector3(seg.sx, 0.05, seg.sz);
        const rimPos  = new THREE.Vector3(
            position.x + seg.x,
            rimY,
            rimZ + seg.z + 0.25
        );

        const rimBody = new CANNON.Body({ mass: 0, material: matFloor });
        rimBody.addShape(new CANNON.Box(new CANNON.Vec3(rimSize.x, rimSize.y, rimSize.z)));
        rimBody.position.set(rimPos.x, rimPos.y, rimPos.z);
        physicsWorld.addBody(rimBody);

        addStaticDebugBox(rimPos, rimSize);
    });
}

// ============================================================
//  HUD PANELS
// ============================================================

function createScorePanel() {
    scoreCanvas  = document.createElement("canvas");
    scoreCanvas.width  = 512;
    scoreCanvas.height = 128;
    scoreContext = scoreCanvas.getContext("2d");
    scoreTexture = new THREE.CanvasTexture(scoreCanvas);

    scorePanel = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 0.25),
        new THREE.MeshBasicMaterial({ map: scoreTexture, transparent: true })
    );

    scorePanel.position.set(3.5, 1.5, -2);
    mainCamera.add(scorePanel);

    updateScorePanel();
}

function updateScorePanel() {
    scoreContext.clearRect(0, 0, scoreCanvas.width, scoreCanvas.height);

    scoreContext.fillStyle = "rgba(0, 0, 0, 0.6)";
    scoreContext.fillRect(0, 0, scoreCanvas.width, scoreCanvas.height);

    scoreContext.fillStyle    = "white";
    scoreContext.font         = "60px Arial";
    scoreContext.textAlign    = "center";
    scoreContext.textBaseline = "middle";
    scoreContext.fillText("Score: " + score, 256, 64);

    scoreTexture.needsUpdate = true;
}

function createInstructionPanel() {
    instructionCanvas        = document.createElement("canvas");
    instructionCanvas.width  = 320;
    instructionCanvas.height = 120;
    instructionContext       = instructionCanvas.getContext("2d");
    instructionTexture       = new THREE.CanvasTexture(instructionCanvas);

    // Background
    instructionContext.fillStyle = "rgba(0, 0, 0, 0.65)";
    instructionContext.fillRect(0, 0, instructionCanvas.width, instructionCanvas.height);

    // Title
    instructionContext.fillStyle    = "white";
    instructionContext.textAlign    = "left";
    instructionContext.textBaseline = "middle";
    instructionContext.font         = "22px Arial";
    instructionContext.fillText("VR Basketball Experience", 15, 25);

    // Controls
    instructionContext.font = "16px Arial";
    instructionContext.fillText("L Click: Grab/Throw", 15,  55);
    instructionContext.fillText("R Click: Teleport",   15,  80);
    instructionContext.fillText("D: Debug | R: Reset",  15, 105);

    instructionTexture.needsUpdate = true;

    instructionPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(0.8, 0.3),
        new THREE.MeshBasicMaterial({ map: instructionTexture, transparent: true })
    );

    instructionPanel.position.set(-1.8, 0.5, -1.0);
    mainCamera.add(instructionPanel);
}

// ============================================================
//  DEBUG HELPERS
// ============================================================

/**
 * Creates a pink wireframe sphere/box that follows a physics body.
 * Only visible when debugEnabled is true.
 */
function addBallDebugMesh(geometry, body) {
    const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: true })
    );

    mesh.visible = debugEnabled;
    visualScene.add(mesh);
    debugMeshes.push(mesh);
    ballDebugMeshes.push({ mesh, body });
}

/**
 * Creates a yellow wireframe box for static colliders (rim, backboard).
 * Only visible when debugEnabled is true.
 */
function addStaticDebugBox(center, halfSize) {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(halfSize.x * 3, halfSize.y * 3, halfSize.z * 3),
        new THREE.MeshBasicMaterial({ color: 0xffff00, wireframe: true })
    );

    mesh.visible = debugEnabled;
    mesh.position.copy(center);
    visualScene.add(mesh);
    debugMeshes.push(mesh);
}